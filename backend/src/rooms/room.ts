/**
 * The Room Durable Object (AGENTS.md, The Room Durable Object): one per room, named by its code,
 * the one authority for its playback. SQLite-backed, with the WebSocket Hibernation API, so an
 * idle room costs no duration: each socket's participant lives in its attachment, and the room's
 * life, state and known participants in its storage, so all survive hibernation. Keep-alives are
 * answered by the WebSocket auto-response without waking it.
 *
 * Only created rooms exist: a socket to any other code is told `roomNotFound` without anything
 * being written. A participant joins with its display name and the protocol version (or comes
 * back with its rejoin token), then sends requests the room applies in arrival order, sending
 * each new state, with the next revision, to everyone. The alarm, every minute, checks presence
 * and ends the room once it has been empty for a minute or has lived 24 hours; ending closes every
 * socket and deletes everything stored. Nothing about a room is ever logged.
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
	type RoomChange,
	type RoomErrorCode,
	type RoomMessage,
	type RoomParticipant
} from '@stargazing/room-protocol';
import { DurableObject } from 'cloudflare:workers';
import * as v from 'valibot';
import { fullBudget, spendMessage, type MessageBudget } from './message-budget.ts';
import { applyChange } from './room-changes.ts';
import {
	ALARM_INTERVAL_MS,
	lifeAtAlarm,
	newRoomLife,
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
	type SocketAttachment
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
	readonly #known = new Map<string, KnownParticipant>();
	/** Each socket's message budget, in memory only: hibernating gives a socket a fresh one. */
	readonly #budgets = new WeakMap<WebSocket, MessageBudget>();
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
		const revised: RevisedState = { revision: 0, state: initialRoomState(now) };
		await this.ctx.storage.put({ [LIFE_KEY]: life, [STATE_KEY]: revised });
		await this.ctx.storage.setAlarm(now + ALARM_INTERVAL_MS);
		this.#life = life;
		this.#revised = revised;
		return true;
	}

	/** A room socket: kept, or refused with `roomNotFound` without anything written. */
	override async fetch(request: Request): Promise<Response> {
		if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
			return new Response(null, { status: 426, headers: { 'Cache-Control': 'no-store' } });
		}
		const pair = new WebSocketPair();
		const [client, server] = [pair[0], pair[1]];
		const now = Date.now();
		if (this.#life !== undefined && now >= this.#life.endsAt) await this.#end();
		if (this.#life === undefined) {
			server.accept();
			closeWithError(server, 'roomNotFound');
			return new Response(null, { status: 101, webSocket: client });
		}
		this.ctx.acceptWebSocket(server);
		const attachment: SocketAttachment = { connectedAt: now, invalidMessages: 0 };
		server.serializeAttachment(attachment);
		return new Response(null, { status: 101, webSocket: client });
	}

	override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
		const attachment = readAttachment(socket);
		if (attachment === undefined || this.#life === undefined) {
			closeWithError(socket, this.#life === undefined ? 'roomEnded' : 'unavailable');
			return;
		}
		// Outside the protocol: never counted, even if it reaches us.
		if (message === KEEP_ALIVE_MESSAGE) return;
		if (!this.#spend(socket)) {
			await this.#close(socket, 'tooManyMessages');
			return;
		}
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

	/** Every minute: presence, the room's end, the next alarm. */
	override async alarm(): Promise<void> {
		const life = this.#life;
		if (life === undefined) return;
		const now = Date.now();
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
		const next = lifeAtAlarm(life, connected.length, now);
		if (next.end) {
			await this.#end();
			return;
		}
		if (next.life !== undefined) {
			this.#life = next.life;
			await this.ctx.storage.put(LIFE_KEY, next.life);
		}
		if (presenceChanged) this.#broadcastParticipants(connected);
		await this.ctx.storage.setAlarm(now + ALARM_INTERVAL_MS);
	}

	/** Reads what the room stored; a room whose records can't be read is ended. */
	async #load(): Promise<void> {
		const stored = await this.ctx.storage.get([LIFE_KEY, STATE_KEY]);
		if (!stored.has(LIFE_KEY)) return;
		const life = v.safeParse(roomLifeSchema, stored.get(LIFE_KEY));
		const revised = v.safeParse(storedStateSchema, stored.get(STATE_KEY));
		const known = await this.ctx.storage.list({ prefix: PARTICIPANT_PREFIX });
		const participants = [...known].map(
			([key, value]) =>
				[key.slice(PARTICIPANT_PREFIX.length), v.safeParse(knownParticipantSchema, value)] as const
		);
		if (!life.success || !revised.success || participants.some(([, result]) => !result.success)) {
			await this.#end();
			return;
		}
		this.#life = life.output;
		this.#revised = revised.output;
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
				await this.#request(attachment.participant.id, message.change);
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
			for (const other of this.#joinedSockets()) {
				if (readAttachment(other)?.participant?.id === id) closeWithError(other, 'replaced');
			}
		}
		if (this.#joinedSockets().length >= MAX_PARTICIPANTS) {
			await this.#close(socket, 'roomFull');
			return;
		}
		const now = Date.now();
		const participant: KnownParticipant = {
			displayName: message.displayName,
			token,
			joinedAt: now
		};
		this.#known.set(id, participant);
		const writes: Record<string, unknown> = { [participantKey(id)]: participant };
		if (!life.occupied) {
			this.#life = { ...life, occupied: true };
			writes[LIFE_KEY] = this.#life;
		}
		await this.ctx.storage.put(writes);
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

	async #request(participant: ParticipantId, change: RoomChange): Promise<void> {
		const current = this.#revised;
		if (current === undefined) return;
		const state = applyChange(current.state, change, Date.now());
		if (state === undefined) return;
		const revised: RevisedState = {
			revision: current.revision + 1,
			changedBy: participant,
			change: change.kind,
			state
		};
		this.#revised = revised;
		await this.ctx.storage.put(STATE_KEY, revised);
		const message: RoomMessage = { type: 'state', revised };
		for (const socket of this.#joinedSockets()) send(socket, message);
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

	/** A socket closed: its participant's place is free; the last one out starts the empty-room timer. */
	async #departed(socket: WebSocket): Promise<void> {
		const life = this.#life;
		if (life === undefined || this.#departedSockets.has(socket)) return;
		this.#departedSockets.add(socket);
		const remaining = this.#joinedSockets().filter((other) => other !== socket);
		if (readAttachment(socket)?.participant !== undefined) this.#broadcastParticipants(remaining);
		if (remaining.length > 0 || !life.occupied) return;
		this.#life = { ...life, occupied: false, lastConnectedAt: Date.now() };
		await this.ctx.storage.put(LIFE_KEY, this.#life);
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
		await this.ctx.storage.delete(forgotten.map(participantKey));
	}

	/** Ends the room: every socket told and closed, everything stored deleted. */
	async #end(): Promise<void> {
		for (const socket of openSockets(this.ctx.getWebSockets())) closeWithError(socket, 'roomEnded');
		this.#life = undefined;
		this.#revised = undefined;
		this.#known.clear();
		await this.ctx.storage.deleteAlarm();
		await this.ctx.storage.deleteAll();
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

	#spend(socket: WebSocket): boolean {
		const now = Date.now();
		const budget = spendMessage(this.#budgets.get(socket) ?? fullBudget(now), now);
		if (budget === undefined) return false;
		this.#budgets.set(socket, budget);
		return true;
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
