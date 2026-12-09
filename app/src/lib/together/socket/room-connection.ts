/**
 * The room socket, from the participant's side (AGENTS.md, Watch together): opens it, joins with
 * the display name and the protocol version (or the rejoin token after a drop), keeps it alive,
 * and reconnects after a drop, coming back as the same participant. Every message from the room
 * is validated by the room protocol; the keep-alive's reply is outside it and never counted.
 * Refusals arrive as an `error` message before the close: some end the room for this participant
 * (it doesn't exist or ended, it is full, the app must be updated, the day's capacity is spent),
 * others are retried (a lost connection, a presence timeout, the network's limit).
 * @module
 */

import {
	encodeMessage,
	KEEP_ALIVE_INTERVAL_MS,
	KEEP_ALIVE_MESSAGE,
	readRoomErrorCode,
	readRoomMessage,
	ROOM_ERROR_CLOSE_CODES,
	ROOM_PROTOCOL_VERSION,
	type DisplayName,
	type ParticipantId,
	type ParticipantMessage,
	type RejoinToken,
	type RoomErrorCode,
	type RoomMessage
} from '@stargazing/room-protocol';

/** The first wait before reconnecting; each failed attempt doubles it. */
export const RECONNECT_DELAY_MS = 1000;

/** The longest wait between reconnection attempts. */
export const MAX_RECONNECT_DELAY_MS = 30_000;

/** The wait after the network's limit on sockets refused one (its period). */
export const RATE_LIMITED_DELAY_MS = 60_000;

/** How many times a first connection is tried before the room counts as unreachable. */
export const FIRST_CONNECTION_ATTEMPTS = 3;

/** How long a socket may stay open without a `welcome` before it is dropped and tried again. */
export const WELCOME_TIMEOUT_MS = 15_000;

/**
 * How many keep-alives in a row may go unanswered (nothing at all arriving from the room) before
 * the socket counts as dead. Counted at each keep-alive, never timed apart: a hidden window's
 * throttled timers delay the check with the keep-alive, so a late reply is never mistaken for none.
 */
export const MAX_UNANSWERED_KEEP_ALIVES = 2;

/** How many invalid messages from the room before the socket is dropped and opened again. */
export const MAX_INVALID_MESSAGES = 10;

/** The socket, as the connection uses it (the DOM's `WebSocket`, or a test double). */
export interface RoomSocketLike {
	send(data: string): void;
	close(code?: number, reason?: string): void;
}

/** What a socket reports, from its opening to its close. */
export interface SocketHandlers {
	readonly open: () => void;
	readonly message: (data: unknown) => void;
	readonly close: (code: number) => void;
}

/** Opens a DOM `WebSocket` to `url`, reporting to `handlers`. */
export function openWebSocket(url: URL, handlers: SocketHandlers): RoomSocketLike {
	const socket = new WebSocket(url);
	socket.addEventListener('open', () => {
		handlers.open();
	});
	socket.addEventListener('message', (event) => {
		handlers.message(event.data);
	});
	socket.addEventListener('close', (event) => {
		handlers.close(event.code);
	});
	return socket;
}

/** Why the room ended for this participant. */
export type RoomEnd =
	/** Refused or closed by the room, for good: the code says why. */
	| { readonly kind: 'refused'; readonly code: RoomErrorCode | 'unknown' }
	/** The first connection never got through: offline, or the backend unavailable right now. */
	| { readonly kind: 'unreachable' }
	/** The participant left. */
	| { readonly kind: 'left' };

/** A message from the room, once joined. */
export type JoinedRoomMessage = Exclude<RoomMessage, { readonly type: 'welcome' | 'error' }>;

/** What happens on the connection. */
export type ConnectionEvent =
	/** Joined (again, after a drop): the room's state and participants as of now. */
	| { readonly type: 'joined'; readonly welcome: Extract<RoomMessage, { type: 'welcome' }> }
	/** A message from the room. */
	| { readonly type: 'message'; readonly message: JoinedRoomMessage }
	/**
	 * The connection dropped; it is being opened again. `code`: why the room closed it, when it
	 * said (`unavailable`: the room couldn't store what was sent, a request's change is lost).
	 */
	| { readonly type: 'reconnecting'; readonly code: RoomErrorCode | 'unknown' | undefined }
	/** The room ended for this participant; nothing more happens. */
	| { readonly type: 'ended'; readonly end: RoomEnd };

/** The codes that end the room for this participant; the others are retried. */
const FINAL_CODES: ReadonlySet<RoomErrorCode | 'unknown'> = new Set([
	'roomNotFound',
	'roomFull',
	'versionMismatch',
	'capacityExhausted',
	'roomEnded',
	'replaced',
	'unknown'
]);

/** The error code a close code stands for, when the `error` message before it was lost. */
function codeOfClose(closeCode: number): RoomErrorCode | undefined {
	for (const [code, value] of Object.entries(ROOM_ERROR_CLOSE_CODES)) {
		const known = readRoomErrorCode(code);
		if (value === closeCode && known !== 'unknown') return known;
	}
	return undefined;
}

/** A random factor between 0.8 and 1.2, so participants dropped together don't return together. */
function jitter(): number {
	const [value = 0] = crypto.getRandomValues(new Uint32Array(1));
	return 0.8 + (value / 0xffffffff) * 0.4;
}

/** What a connection needs. */
export interface ConnectionOptions {
	readonly url: URL;
	readonly displayName: DisplayName;
	/** Opens a socket ({@link openWebSocket} outside tests). */
	readonly openSocket: (url: URL, handlers: SocketHandlers) => RoomSocketLike;
	readonly listener: (event: ConnectionEvent) => void;
}

/** One participant's connection to one room. */
export class RoomConnection {
	readonly #options: ConnectionOptions;
	#socket: RoomSocketLike | undefined;
	#rejoin: { participantId: ParticipantId; token: RejoinToken } | undefined;
	#joined = false;
	#everJoined = false;
	#ended = false;
	#attempts = 0;
	#invalidMessages = 0;
	/** The `error` the room sent before closing the socket, if any. */
	#refusal: RoomErrorCode | 'unknown' | undefined;
	#keepAliveTimer: ReturnType<typeof setInterval> | undefined;
	/** The keep-alives sent since anything last arrived from the room. */
	#unanswered = 0;
	#welcomeTimer: ReturnType<typeof setTimeout> | undefined;
	#reconnectTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(options: ConnectionOptions) {
		this.#options = options;
	}

	/** Whether the participant is in the room right now (joined on an open socket). */
	get joined(): boolean {
		return this.#joined;
	}

	/** Opens the socket and joins. */
	start(): void {
		this.#connect();
	}

	/** Sends `message` to the room; `false` when not joined (it is then dropped). */
	send(message: Exclude<ParticipantMessage, { readonly type: 'join' }>): boolean {
		if (!this.#joined || this.#socket === undefined) return false;
		try {
			this.#socket.send(encodeMessage(message));
			return true;
		} catch {
			return false;
		}
	}

	/** Leaves the room: tells it, closes the socket, and ends. */
	leave(): void {
		if (this.#ended) return;
		this.send({ type: 'leave' });
		this.#end({ kind: 'left' });
	}

	#connect(): void {
		if (this.#ended) return;
		this.#attempts++;
		this.#refusal = undefined;
		this.#invalidMessages = 0;
		let socket: RoomSocketLike | undefined;
		const handlers: SocketHandlers = {
			open: () => {
				if (socket === this.#socket) this.#onOpen();
			},
			message: (data) => {
				if (socket === this.#socket) this.#onFrame(data);
			},
			close: (code) => {
				if (socket === this.#socket) this.#onClose(code);
			}
		};
		try {
			socket = this.#options.openSocket(this.#options.url, handlers);
		} catch {
			this.#scheduleReconnect(RECONNECT_DELAY_MS);
			return;
		}
		this.#socket = socket;
	}

	#onOpen(): void {
		this.#sendRaw(
			encodeMessage({
				type: 'join',
				version: ROOM_PROTOCOL_VERSION,
				displayName: this.#options.displayName,
				...(this.#rejoin === undefined ? {} : { rejoin: this.#rejoin })
			})
		);
		this.#unanswered = 0;
		this.#keepAliveTimer = setInterval(() => {
			this.#keepAlive();
		}, KEEP_ALIVE_INTERVAL_MS);
		this.#welcomeTimer = setTimeout(() => {
			this.#drop();
		}, WELCOME_TIMEOUT_MS);
	}

	/** Sends a keep-alive, unless the last ones went unanswered: the socket is dead then. */
	#keepAlive(): void {
		if (this.#unanswered >= MAX_UNANSWERED_KEEP_ALIVES) {
			this.#drop();
			return;
		}
		this.#unanswered++;
		this.#sendRaw(KEEP_ALIVE_MESSAGE);
	}

	#onFrame(data: unknown): void {
		this.#unanswered = 0;
		const read = typeof data === 'string' ? readRoomMessage(data) : undefined;
		if (read?.kind === 'keepAlive') return;
		if (read?.kind !== 'message') {
			this.#invalidMessages++;
			if (this.#invalidMessages >= MAX_INVALID_MESSAGES) this.#drop();
			return;
		}
		const { message } = read;
		switch (message.type) {
			case 'error':
				this.#refusal = message.code;
				return;
			case 'welcome':
				clearTimeout(this.#welcomeTimer);
				this.#rejoin = { participantId: message.participantId, token: message.rejoinToken };
				this.#joined = true;
				this.#everJoined = true;
				this.#attempts = 0;
				this.#options.listener({ type: 'joined', welcome: message });
				return;
			case 'state':
			case 'participants':
			case 'clockReply':
				if (this.#joined) this.#options.listener({ type: 'message', message });
				return;
			default: {
				const unhandled: never = message;
				throw new Error(`Unhandled room message: ${String(unhandled)}`);
			}
		}
	}

	#onClose(closeCode: number): void {
		this.#stopSocketTimers();
		this.#socket = undefined;
		const wasJoined = this.#joined;
		this.#joined = false;
		if (this.#ended) return;
		const code = this.#refusal ?? codeOfClose(closeCode);
		if (code !== undefined && FINAL_CODES.has(code)) {
			this.#end({ kind: 'refused', code });
			return;
		}
		if (code === 'rejoinRefused') {
			// The room forgot this participant: join again as a new one, at once.
			this.#rejoin = undefined;
			this.#connect();
			return;
		}
		if (!this.#everJoined && this.#attempts >= FIRST_CONNECTION_ATTEMPTS) {
			this.#end({ kind: 'unreachable' });
			return;
		}
		if (wasJoined) this.#options.listener({ type: 'reconnecting', code });
		const backoff = Math.min(MAX_RECONNECT_DELAY_MS, RECONNECT_DELAY_MS * 2 ** this.#attempts);
		this.#scheduleReconnect(code === 'rateLimited' ? RATE_LIMITED_DELAY_MS : backoff);
	}

	#scheduleReconnect(delay: number): void {
		clearTimeout(this.#reconnectTimer);
		this.#reconnectTimer = setTimeout(() => {
			this.#connect();
		}, delay * jitter());
	}

	/** Drops a socket that stopped answering, or misbehaves: its close reconnects. */
	#drop(): void {
		const socket = this.#socket;
		if (socket === undefined) return;
		try {
			socket.close();
		} catch {
			// Closed already.
		}
		// A dead socket may never report its close: act on it now.
		this.#onClose(1006);
	}

	#sendRaw(text: string): void {
		try {
			this.#socket?.send(text);
		} catch {
			// Closing: its close event follows.
		}
	}

	#end(end: RoomEnd): void {
		if (this.#ended) return;
		this.#ended = true;
		this.#joined = false;
		this.#stopSocketTimers();
		clearTimeout(this.#reconnectTimer);
		const socket = this.#socket;
		this.#socket = undefined;
		try {
			socket?.close(1000, 'left');
		} catch {
			// Closed already.
		}
		this.#options.listener({ type: 'ended', end });
	}

	#stopSocketTimers(): void {
		clearInterval(this.#keepAliveTimer);
		clearTimeout(this.#welcomeTimer);
	}
}
