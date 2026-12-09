/**
 * The Room Durable Object (AGENTS.md, The Room Durable Object): one per room, named by its code,
 * the one authority for its playback. SQLite-backed, with the WebSocket Hibernation API, so an
 * idle room costs no duration: each socket's participant lives in its attachment, and the room's
 * life, state and known participants in its storage, so all survive hibernation. Keep-alives are
 * answered by the WebSocket auto-response without waking it.
 *
 * Only created rooms exist: a socket to any other code is told `roomNotFound` without anything
 * being written. A participant joins with its display name and the protocol version (or comes
 * back with its rejoin token), then sends numbered requests the room applies in arrival order,
 * sending each new state, with the next revision and the number of the request that made it, to
 * everyone. Budgets bound what a socket sends and what the room stores (`budgets.ts`): a socket
 * that spends one is closed with `tooManyMessages`. The alarm, every minute, checks presence
 * and ends the room once it has been empty for a minute or has lived 24 hours; ending closes every
 * socket and deletes everything stored. Nothing about a room is ever logged.
 *
 * Storage can fail, the day's free allowance spent above all (`capacity.ts`): a join or a request
 * that can't be stored is refused (`capacityExhausted`, which the app shows as unavailable until
 * midnight UTC, or `unavailable` for anything else), and the room's end stays recoverable. The next
 * alarm is scheduled before anything else is written, ending schedules one before it deletes
 * anything, and an end whose deletion failed is done again by that alarm; a socket or a message
 * ends a room that is over (a message only past its 24 hours: whoever sent it is there), and a
 * socket opening or closing restores the alarm of a living room,
 * should it have been lost (every departure, not only the last one out's: a participant whose
 * connection died without a close still looks connected until the alarm's presence check). So
 * everything is deleted when the room ends, or once storage allows again, with one exception: while
 * writes are refused (the day's storage-write allowance spent), the alarm can be lost past
 * Cloudflare's retries and nothing deleted, so a room's display names and rejoin tokens may remain,
 * a room ending meanwhile included (its records then read as a living room, maybe still occupied).
 * They are deleted once the room is woken again after the allowance resets and then ends: the next
 * socket to its code ends a room that is over, and otherwise brings it back with its alarm, which
 * ends it as usual once everyone has left. If nobody opens its code again, they remain.
 * @module
 */

import {
	encodeMessage,
	initialRoomState,
	KEEP_ALIVE_MESSAGE,
	KEEP_ALIVE_REPLY,
	MAX_PARTICIPANTS,
	participantIdSchema,
	readParticipantMessage,
	rejoinTokenSchema,
	type ParticipantId,
	type ParticipantMessage,
	type RejoinToken,
	type RevisedState,
	type RoomErrorCode,
	type RoomMessage,
	type RoomParticipant
} from '@stargazing/room-protocol';
import { DurableObject } from 'cloudflare:workers';
import * as v from 'valibot';
import { logError } from '../log.ts';
import { isCapacityExhausted } from './capacity.ts';
import {
	fullBudget,
	MESSAGE_RATE,
	REQUEST_RATE,
	ROOM_CHANGE_RATE,
	spend,
	type Budget
} from './budgets.ts';
import { applyChange } from './room-changes.ts';
import {
	ALARM_INTERVAL_MS,
	lifeAtAlarm,
	newRoomLife,
	roomIsOver,
	socketExpiry,
	type RoomLife
} from './room-lifetime.ts';
import {
	knownParticipantSchema,
	LIFE_KEY,
	MAX_KNOWN_PARTICIPANTS,
	PARTICIPANT_PREFIX,
	participantKey,
	roomLifeSchema,
	socketAttachmentSchema,
	STATE_KEY,
	storedStateSchema,
	type KnownParticipant,
	type SocketAttachment,
	type StoredState
} from './room-records.ts';
import { closeWithError } from './refuse-socket.ts';

/** How many invalid messages a socket may send before it is closed. */
export const MAX_INVALID_MESSAGES = 10;

/** The bytes of a rejoin token. */
const REJOIN_TOKEN_BYTES = 32;

/** A participant's id and its socket's attachment, once it joined. */
type JoinedAttachment = SocketAttachment & {
	readonly participant: NonNullable<SocketAttachment['participant']>;
};

/** A message once joined: any but `join`. */
type JoinedMessage = Exclude<ParticipantMessage, { readonly type: 'join' }>;

/** A room, by its code. */
export class Room extends DurableObject<Env> {
	/** The room's life; `undefined` for a room never created, or ended. */
	#life: RoomLife | undefined;
	#revised: RevisedState | undefined;
	/** What is left of the room's change budget, stored with its state. */
	#changes: Budget | undefined;
	readonly #known = new Map<string, KnownParticipant>();
	/**
	 * The sockets whose departure was handled already (the room closed them, then their close
	 * handshake arrives), so the others hear of it once.
	 */
	readonly #departedSockets = new WeakSet<WebSocket>();

	constructor(context: DurableObjectState, environment: Env) {
		super(context, environment);
		context.setWebSocketAutoResponse(
			new WebSocketRequestResponsePair(KEEP_ALIVE_MESSAGE, KEEP_ALIVE_REPLY)
		);
		void context.blockConcurrencyWhile(() => this.#load());
	}

	/**
	 * Creates the room, unless its code is in use: whether it was created. The Worker draws
	 * another code when it wasn't.
	 */
	async create(): Promise<boolean> {
		if (this.#life !== undefined) return false;
		const now = Date.now();
		const life = newRoomLife(now);
		const stored: StoredState = {
			revised: { revision: 0, state: initialRoomState(now) },
			changes: fullBudget(ROOM_CHANGE_RATE, now)
		};
		// First: should the records fail, the alarm finds no room and deletes whatever was written.
		await this.ctx.storage.setAlarm(now + ALARM_INTERVAL_MS);
		await this.ctx.storage.put({ [LIFE_KEY]: life, [STATE_KEY]: stored });
		this.#life = life;
		this.#revised = stored.revised;
		this.#changes = stored.changes;
		return true;
	}

	/** A room socket: kept, or refused with `roomNotFound` without anything written. */
	override async fetch(request: Request): Promise<Response> {
		if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
			return new Response(null, { status: 426, headers: { 'Cache-Control': 'no-store' } });
		}
		const pair = new WebSocketPair();
		const [client, server] = [pair[0], pair[1]];
		await this.#endIfOver();
		if (this.#life === undefined) {
			server.accept();
			closeWithError(server, 'roomNotFound');
			return new Response(null, { status: 101, webSocket: client });
		}
		await this.#restoreAlarm();
		this.ctx.acceptWebSocket(server);
		const now = Date.now();
		const attachment: SocketAttachment = {
			connectedAt: now,
			invalidMessages: 0,
			messages: fullBudget(MESSAGE_RATE, now),
			requests: fullBudget(REQUEST_RATE, now)
		};
		server.serializeAttachment(attachment);
		return new Response(null, { status: 101, webSocket: client });
	}

	override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
		// Whoever sends is there: a socket opened just before the empty minute ended mustn't be
		// ended by its own join. Every open socket counts; the alarm still closes those that never join.
		await this.#endIfOver(openSockets(this.ctx.getWebSockets()).length);
		const received = readAttachment(socket);
		if (received === undefined || this.#life === undefined) {
			closeWithError(socket, this.#life === undefined ? 'roomEnded' : 'unavailable');
			return;
		}
		// Outside the protocol: never counted, even if it reaches us.
		if (message === KEEP_ALIVE_MESSAGE) return;
		const messages = spend(MESSAGE_RATE, received.messages, Date.now());
		if (messages === undefined) {
			await this.#close(socket, 'tooManyMessages');
			return;
		}
		const attachment: SocketAttachment = { ...received, messages };
		socket.serializeAttachment(attachment);
		const read = typeof message === 'string' ? readParticipantMessage(message) : undefined;
		switch (read?.kind) {
			case 'keepAlive':
				return;
			case 'versionMismatch':
				await this.#close(socket, 'versionMismatch');
				return;
			case 'message':
				await this.#onMessage(socket, attachment, read.message);
				return;
			case 'invalid':
			case undefined:
				await this.#invalid(socket, attachment);
				return;
			default: {
				const unhandled: never = read;
				throw new Error(`Unhandled read: ${String(unhandled)}`);
			}
		}
	}

	override async webSocketClose(socket: WebSocket, code: number): Promise<void> {
		try {
			// The other side closed: complete the closing handshake. 1005 and 1006 can't be sent.
			socket.close(code === 1005 || code === 1006 ? 1000 : code);
		} catch {
			// Already closed.
		}
		await this.#departed(socket);
	}

	override async webSocketError(socket: WebSocket): Promise<void> {
		await this.#departed(socket);
	}

	/**
	 * Every minute: the next alarm first, then presence and the room's end. A room with no life
	 * left (an end whose deletion failed, records that failed as it was created) is deleted again.
	 * When even the next alarm can't be scheduled, the alarm fails, and the runtime retries it.
	 */
	override async alarm(): Promise<void> {
		const life = this.#life;
		const now = Date.now();
		await this.ctx.storage.setAlarm(now + ALARM_INTERVAL_MS);
		if (life === undefined) {
			await this.#deleteEverything();
			return;
		}
		let presenceChanged = false;
		for (const socket of openSockets(this.ctx.getWebSockets())) {
			const attachment = readAttachment(socket);
			const lastKeepAliveAt = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime();
			const expiry =
				attachment === undefined
					? 'presenceTimeout'
					: socketExpiry(
							{
								connectedAt: attachment.connectedAt,
								joined: attachment.participant !== undefined,
								lastKeepAliveAt
							},
							now
						);
			if (expiry === undefined) continue;
			closeWithError(socket, expiry);
			this.#departedSockets.add(socket);
			presenceChanged ||= attachment?.participant !== undefined;
		}
		const connected = this.#joinedSockets();
		const joining = openSockets(this.ctx.getWebSockets()).length - connected.length;
		const next = lifeAtAlarm(life, { joined: connected.length, joining }, now);
		if (next.end) {
			await this.#end();
			return;
		}
		if (next.life !== undefined) {
			this.#life = next.life;
			await this.#tolerate('storing the life', () => this.ctx.storage.put(LIFE_KEY, next.life));
		}
		if (presenceChanged) this.#broadcastParticipants(connected);
	}

	/** Reads what the room stored; a room whose records can't be read is ended. */
	async #load(): Promise<void> {
		const stored = await this.ctx.storage.get([LIFE_KEY, STATE_KEY]);
		if (!stored.has(LIFE_KEY)) return;
		const life = v.safeParse(roomLifeSchema, stored.get(LIFE_KEY));
		const state = v.safeParse(storedStateSchema, stored.get(STATE_KEY));
		const known = await this.ctx.storage.list({ prefix: PARTICIPANT_PREFIX });
		const participants = [...known].map(
			([key, value]) =>
				[key.slice(PARTICIPANT_PREFIX.length), v.safeParse(knownParticipantSchema, value)] as const
		);
		if (!life.success || !state.success || participants.some(([, result]) => !result.success)) {
			await this.#end();
			return;
		}
		this.#life = life.output;
		this.#revised = state.output.revised;
		this.#changes = state.output.changes;
		for (const [id, result] of participants) {
			if (result.success) this.#known.set(id, result.output);
		}
	}

	async #onMessage(
		socket: WebSocket,
		attachment: SocketAttachment,
		message: ParticipantMessage
	): Promise<void> {
		if (message.type === 'join') {
			if (attachment.participant === undefined) await this.#join(socket, attachment, message);
			else await this.#invalid(socket, attachment);
			return;
		}
		if (!isJoined(attachment)) {
			await this.#invalid(socket, attachment);
			return;
		}
		await this.#onJoinedMessage(socket, attachment, message);
	}

	async #onJoinedMessage(
		socket: WebSocket,
		attachment: JoinedAttachment,
		message: JoinedMessage
	): Promise<void> {
		switch (message.type) {
			case 'request':
				await this.#request(socket, attachment, message);
				return;
			case 'clockSample':
				send(socket, { type: 'clockReply', id: message.id, roomTime: Date.now() });
				return;
			case 'status':
				this.#status(socket, attachment, message.buffering, message.provider);
				return;
			case 'leave':
				socket.close(1000, 'left');
				await this.#departed(socket);
				return;
			default: {
				const unhandled: never = message;
				throw new Error(`Unhandled message: ${String(unhandled)}`);
			}
		}
	}

	async #join(
		socket: WebSocket,
		attachment: SocketAttachment,
		message: Extract<ParticipantMessage, { readonly type: 'join' }>
	): Promise<void> {
		const life = this.#life;
		const revised = this.#revised;
		if (life === undefined || revised === undefined) return;
		let id: ParticipantId;
		let token: RejoinToken;
		if (message.rejoin === undefined) {
			id = v.parse(participantIdSchema, crypto.randomUUID());
			token = newRejoinToken();
		} else {
			const known = this.#known.get(message.rejoin.participantId);
			if (known === undefined || !tokensMatch(known.token, message.rejoin.token)) {
				await this.#close(socket, 'rejoinRefused');
				return;
			}
			id = message.rejoin.participantId;
			token = known.token;
		}
		// The participant's other sockets are replaced only once this one is stored: should the
		// write fail, the participant keeps the socket it had.
		const replaced = this.#joinedSockets().filter(
			(other) => readAttachment(other)?.participant?.id === id
		);
		if (this.#joinedSockets().length - replaced.length >= MAX_PARTICIPANTS) {
			await this.#close(socket, 'roomFull');
			return;
		}
		const now = Date.now();
		const participant: KnownParticipant = {
			displayName: message.displayName,
			token,
			joinedAt: now
		};
		const occupiedLife: RoomLife = { ...life, occupied: true };
		const writes: Record<string, unknown> = { [participantKey(id)]: participant };
		if (!life.occupied) writes[LIFE_KEY] = occupiedLife;
		try {
			await this.ctx.storage.put(writes);
		} catch (error) {
			await this.#close(socket, storageRefusal('storing a participant', error));
			return;
		}
		for (const other of replaced) closeWithError(other, 'replaced');
		this.#known.set(id, participant);
		this.#life = occupiedLife;
		await this.#forgetOldParticipants();
		const joined: JoinedAttachment = {
			...attachment,
			joinedAt: now,
			participant: { id, displayName: message.displayName, buffering: false }
		};
		socket.serializeAttachment(joined);
		const connected = this.#joinedSockets();
		send(socket, {
			type: 'welcome',
			participantId: id,
			rejoinToken: token,
			revised,
			participants: participantsOf(connected)
		});
		this.#broadcastParticipants(connected, socket);
	}

	/**
	 * Applies a request, sending the new state with the request's number, which tells its
	 * participant that this request and every earlier one of its socket were processed. A request
	 * that changes nothing sends nothing: a later one's state answers it. A socket whose request
	 * budget is spent, or whose change finds the room's change budget spent, is closed with
	 * `tooManyMessages`: the change is lost, and the participant rejoins and follows the room.
	 */
	async #request(
		socket: WebSocket,
		attachment: JoinedAttachment,
		{ change, requestNumber }: Extract<ParticipantMessage, { readonly type: 'request' }>
	): Promise<void> {
		const current = this.#revised;
		const roomBudget = this.#changes;
		if (current === undefined || roomBudget === undefined) return;
		const now = Date.now();
		const requests = spend(REQUEST_RATE, attachment.requests, now);
		if (requests === undefined) {
			await this.#close(socket, 'tooManyMessages');
			return;
		}
		socket.serializeAttachment({ ...attachment, requests });
		const state = applyChange(current.state, change, now);
		if (state === undefined) return;
		const changes = spend(ROOM_CHANGE_RATE, roomBudget, now);
		if (changes === undefined) {
			await this.#close(socket, 'tooManyMessages');
			return;
		}
		const revised: RevisedState = {
			revision: current.revision + 1,
			changedBy: attachment.participant.id,
			change: change.kind,
			requestNumber,
			state
		};
		const stored: StoredState = { revised, changes };
		try {
			await this.ctx.storage.put(STATE_KEY, stored);
		} catch (error) {
			await this.#refuseRequest(socket, storageRefusal('storing a state', error));
			return;
		}
		this.#revised = revised;
		this.#changes = changes;
		const message: RoomMessage = { type: 'state', revised };
		for (const other of this.#joinedSockets()) send(other, message);
	}

	/**
	 * A request couldn't be stored: with the day's allowance spent, the room can't keep its state
	 * any more, and everyone is told; for anything else, the participant who asked is told
	 * `unavailable`: the change is lost; the participant rejoins and follows the room.
	 */
	async #refuseRequest(socket: WebSocket, code: RoomErrorCode): Promise<void> {
		const refused = code === 'capacityExhausted' ? this.#joinedSockets() : [socket];
		for (const other of refused) await this.#close(other, code);
	}

	#status(
		socket: WebSocket,
		attachment: JoinedAttachment,
		buffering: boolean,
		provider: string | undefined
	): void {
		const { participant } = attachment;
		if (participant.buffering === buffering && participant.provider === provider) return;
		const base = { id: participant.id, displayName: participant.displayName, buffering };
		const updated: JoinedAttachment = {
			...attachment,
			participant: provider === undefined ? base : { ...base, provider }
		};
		socket.serializeAttachment(updated);
		this.#broadcastParticipants(this.#joinedSockets());
	}

	/**
	 * A socket closed: its participant's place is free, and the alarm that checks presence and ends
	 * the room is restored should it have been lost meanwhile. Every departure restores it, not
	 * only the last one out's: a participant whose client vanished without a close still looks
	 * connected, and only the alarm's presence check frees its place. The last one out starts the
	 * empty-room timer.
	 */
	async #departed(socket: WebSocket): Promise<void> {
		const life = this.#life;
		if (life === undefined || this.#departedSockets.has(socket)) return;
		this.#departedSockets.add(socket);
		const remaining = this.#joinedSockets().filter((other) => other !== socket);
		if (readAttachment(socket)?.participant !== undefined) this.#broadcastParticipants(remaining);
		if (remaining.length > 0 || !life.occupied) {
			await this.#restoreAlarm();
			return;
		}
		// Kept in memory whatever storage does: the alarm ends the room from it.
		const emptyLife: RoomLife = { ...life, occupied: false, lastConnectedAt: Date.now() };
		this.#life = emptyLife;
		await this.#restoreAlarm();
		await this.#tolerate('storing the life', () => this.ctx.storage.put(LIFE_KEY, emptyLife));
	}

	/** Forgets the participants who last joined longest ago, beyond those the room remembers. */
	async #forgetOldParticipants(): Promise<void> {
		if (this.#known.size <= MAX_KNOWN_PARTICIPANTS) return;
		const connected = new Set<string | undefined>(
			this.#joinedSockets().map((socket) => readAttachment(socket)?.participant?.id)
		);
		const forgotten = [...this.#known]
			.filter(([id]) => !connected.has(id))
			.toSorted(([, first], [, second]) => first.joinedAt - second.joinedAt)
			.slice(0, this.#known.size - MAX_KNOWN_PARTICIPANTS)
			.map(([id]) => id);
		for (const id of forgotten) this.#known.delete(id);
		// Left over, they are forgotten again at a later join, and deleted with the room anyway.
		await this.#tolerate('forgetting participants', () =>
			this.ctx.storage.delete(forgotten.map(participantKey))
		);
	}

	/**
	 * Ends the room if it is over, whatever woke it (its alarm may have been lost), with `present`
	 * participants in it: those joined unless the caller knows of more.
	 */
	async #endIfOver(present = this.#joinedSockets().length): Promise<void> {
		const life = this.#life;
		if (life !== undefined && roomIsOver(life, present, Date.now())) await this.#end();
	}

	/**
	 * Schedules the alarm again if it was lost (scheduling it failed past the runtime's retries,
	 * the day's storage-write allowance spent): a living room never stays without one. Written only
	 * when missing.
	 */
	async #restoreAlarm(): Promise<void> {
		await this.#tolerate('restoring the alarm', async () => {
			if ((await this.ctx.storage.getAlarm()) !== null) return;
			await this.ctx.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS);
		});
	}

	/**
	 * Ends the room: every socket told and closed, everything stored deleted. Whatever woke the
	 * room, an alarm is scheduled first, so a deletion that fails is done again by it (see `alarm`).
	 */
	async #end(): Promise<void> {
		for (const socket of openSockets(this.ctx.getWebSockets())) closeWithError(socket, 'roomEnded');
		this.#life = undefined;
		this.#revised = undefined;
		this.#changes = undefined;
		this.#known.clear();
		await this.#tolerate('scheduling the deletion', () =>
			this.ctx.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS)
		);
		await this.#deleteEverything();
	}

	/**
	 * Deletes everything stored, then the alarm. When the deletion fails, the alarm stays (an alarm
	 * that runs with no life left calls this again; see `alarm`).
	 */
	async #deleteEverything(): Promise<void> {
		await this.#tolerate('deleting the room', async () => {
			await this.ctx.storage.deleteAll();
			await this.ctx.storage.deleteAlarm();
		});
	}

	/**
	 * Runs a write the room can do without (it keeps working from memory, and a later wake writes
	 * or deletes again), logging a failure unless it is the day's allowance, which is expected.
	 */
	async #tolerate(what: string, write: () => Promise<unknown>): Promise<void> {
		try {
			await write();
		} catch (error) {
			if (!isCapacityExhausted(error)) logError(what, error);
		}
	}

	async #invalid(socket: WebSocket, attachment: SocketAttachment): Promise<void> {
		const invalidMessages = attachment.invalidMessages + 1;
		if (invalidMessages >= MAX_INVALID_MESSAGES) {
			await this.#close(socket, 'invalidMessages');
			return;
		}
		socket.serializeAttachment({ ...attachment, invalidMessages });
	}

	/** Closes `socket` with `code`, then frees its participant's place. */
	async #close(socket: WebSocket, code: RoomErrorCode): Promise<void> {
		closeWithError(socket, code);
		await this.#departed(socket);
	}

	/** The open sockets whose participant joined. */
	#joinedSockets(): WebSocket[] {
		return openSockets(this.ctx.getWebSockets()).filter(
			(socket) => readAttachment(socket)?.participant !== undefined
		);
	}

	/** Sends the participants of `connected` to each of them but `except`. */
	#broadcastParticipants(connected: readonly WebSocket[], except?: WebSocket): void {
		const message: RoomMessage = { type: 'participants', participants: participantsOf(connected) };
		for (const socket of connected) {
			if (socket !== except) send(socket, message);
		}
	}
}

/**
 * The refusal of a join or a request whose write failed: `capacityExhausted` once the day's
 * allowance is spent, `unavailable` (logged) for anything else.
 */
function storageRefusal(what: string, error: unknown): RoomErrorCode {
	if (isCapacityExhausted(error)) return 'capacityExhausted';
	logError(what, error);
	return 'unavailable';
}

/** The sockets still open (a socket being closed is no longer in the room). */
function openSockets(sockets: readonly WebSocket[]): WebSocket[] {
	return sockets.filter((socket) => socket.readyState === WebSocket.READY_STATE_OPEN);
}

/** `socket`'s attachment, or `undefined` when it has none or it can't be read. */
function readAttachment(socket: WebSocket): SocketAttachment | undefined {
	const result = v.safeParse(socketAttachmentSchema, socket.deserializeAttachment());
	return result.success ? result.output : undefined;
}

function isJoined(attachment: SocketAttachment): attachment is JoinedAttachment {
	return attachment.participant !== undefined;
}

/** The participants joined on `sockets`, as the room lists them: in the order they joined. */
function participantsOf(sockets: readonly WebSocket[]): RoomParticipant[] {
	return sockets
		.flatMap((socket) => {
			const attachment = readAttachment(socket);
			return attachment?.participant === undefined
				? []
				: [{ joinedAt: attachment.joinedAt ?? 0, participant: attachment.participant }];
		})
		.toSorted((first, second) => first.joinedAt - second.joinedAt)
		.map(({ participant }) => participant);
}

/** Sends `message` on `socket`; a socket closing meanwhile misses it, as it would any other. */
function send(socket: WebSocket, message: RoomMessage): void {
	try {
		socket.send(encodeMessage(message));
	} catch {
		// Closed meanwhile: its close event frees its place.
	}
}

/** A new rejoin token: 32 random bytes in base64url, without padding. */
function newRejoinToken(): RejoinToken {
	const bytes = crypto.getRandomValues(new Uint8Array(REJOIN_TOKEN_BYTES));
	const base64 = btoa(String.fromCharCode(...bytes));
	return v.parse(
		rejoinTokenSchema,
		base64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '')
	);
}

/** Whether two rejoin tokens are the same, compared in constant time. */
function tokensMatch(known: string, offered: string): boolean {
	const encoder = new TextEncoder();
	const first = encoder.encode(known);
	const second = encoder.encode(offered);
	if (first.byteLength !== second.byteLength) return false;
	return crypto.subtle.timingSafeEqual(first, second);
}
