/**
 * Tests of the room connection: joining, the keep-alive kept outside the protocol, messages
 * validated, refusals that end the room and those retried, reconnection with backoff as the same
 * participant, a refused rejoin, a socket that went silent, and leaving.
 * @module
 */

import { displayNameSchema, KEEP_ALIVE_INTERVAL_MS } from '@stargazing/room-protocol';
import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	FIRST_CONNECTION_ATTEMPTS,
	RoomConnection,
	MAX_UNANSWERED_KEEP_ALIVES,
	type ConnectionEvent,
	type RoomSocketLike,
	type SocketHandlers
} from './room-connection.ts';

const PARTICIPANT = '0b6c3c1e-5f0a-4c8e-9d2a-7a1b2c3d4e5f';
const TOKEN = 'A'.repeat(43);
const welcome = {
	type: 'welcome',
	participantId: PARTICIPANT,
	rejoinToken: TOKEN,
	revised: { revision: 0, state: { speed: 1, playing: false, position: 0, at: 1000 } },
	participants: [{ id: PARTICIPANT, displayName: 'Alex', buffering: false }]
};

/** A socket the test drives: it records what is sent and fires what the test asks for. */
class FakeSocket implements RoomSocketLike {
	readonly sent: string[] = [];
	closed = false;
	readonly #handlers: SocketHandlers;

	constructor(handlers: SocketHandlers) {
		this.#handlers = handlers;
	}
	send(data: string): void {
		this.sent.push(data);
	}
	close(): void {
		this.closed = true;
	}
	open(): void {
		this.#handlers.open();
	}
	receive(message: unknown): void {
		this.#handlers.message(typeof message === 'string' ? message : JSON.stringify(message));
	}
	end(code = 1006): void {
		this.#handlers.close(code);
	}
	/** The messages sent, parsed, keep-alives left as text. */
	get messages(): unknown[] {
		return this.sent.map((text): unknown => (text === 'ping' ? text : JSON.parse(text)));
	}
}

/** A connection whose sockets the test holds, in the order they were opened. */
function connection(): { sockets: FakeSocket[]; events: ConnectionEvent[]; room: RoomConnection } {
	const sockets: FakeSocket[] = [];
	const events: ConnectionEvent[] = [];
	const room = new RoomConnection({
		url: new URL('wss://api.stargazing.tv/v0/rooms/7KQ2M9XD/socket'),
		displayName: v.parse(displayNameSchema, 'Alex'),
		openSocket: (_url, handlers) => {
			const socket = new FakeSocket(handlers);
			sockets.push(socket);
			return socket;
		},
		listener: (event) => events.push(event)
	});
	return { sockets, events, room };
}

/** The last socket opened. */
function last(sockets: readonly FakeSocket[]): FakeSocket {
	const socket = sockets.at(-1);
	if (socket === undefined) throw new Error('no socket opened');
	return socket;
}

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

describe('RoomConnection', () => {
	it('joins with the display name and the protocol version once open', () => {
		const { sockets, events, room } = connection();
		room.start();
		last(sockets).open();
		expect(last(sockets).messages).toEqual([{ type: 'join', version: 0, displayName: 'Alex' }]);
		last(sockets).receive(welcome);
		expect(events).toEqual([{ type: 'joined', welcome }]);
		expect(room.joined).toBe(true);
	});

	it('sends a keep-alive every 20 s, and ignores its reply', () => {
		const { sockets, events, room } = connection();
		room.start();
		last(sockets).open();
		last(sockets).receive(welcome);
		vi.advanceTimersByTime(40_000);
		expect(last(sockets).sent.filter((text) => text === 'ping')).toHaveLength(2);
		for (let index = 0; index < 20; index++) last(sockets).receive('pong');
		expect(events).toHaveLength(1);
		expect(last(sockets).closed).toBe(false);
	});

	it('passes valid messages on once joined, and drops invalid ones until there are too many', () => {
		const { sockets, events, room } = connection();
		room.start();
		last(sockets).open();
		last(sockets).receive({ type: 'clockReply', id: 1, roomTime: 5 });
		last(sockets).receive(welcome);
		last(sockets).receive({ type: 'clockReply', id: 2, roomTime: 5 });
		expect(events.map((event) => event.type)).toEqual(['joined', 'message']);
		for (let index = 0; index < 9; index++) last(sockets).receive({ type: 'chat' });
		expect(last(sockets).closed).toBe(false);
		last(sockets).receive('{');
		expect(last(sockets).closed).toBe(true);
		expect(events.at(-1)).toEqual({ type: 'reconnecting' });
	});

	it.each([
		'roomNotFound',
		'roomFull',
		'versionMismatch',
		'roomEnded',
		'capacityExhausted',
		'replaced',
		'somethingNew'
	])('ends the room when refused with %s', (code) => {
		const { sockets, events, room } = connection();
		room.start();
		last(sockets).open();
		last(sockets).receive({ type: 'error', code });
		last(sockets).end(4000);
		expect(events).toEqual([
			{ type: 'ended', end: { kind: 'refused', code: code === 'somethingNew' ? 'unknown' : code } }
		]);
		vi.advanceTimersByTime(120_000);
		expect(sockets).toHaveLength(1);
	});

	it('reads the close code when the error message was lost', () => {
		const { sockets, events, room } = connection();
		room.start();
		last(sockets).open();
		last(sockets).end(4001);
		expect(events).toEqual([{ type: 'ended', end: { kind: 'refused', code: 'roomFull' } }]);
	});

	it('reconnects after a drop and rejoins as the same participant, with backoff', () => {
		const { sockets, events, room } = connection();
		room.start();
		last(sockets).open();
		last(sockets).receive(welcome);
		last(sockets).end();
		expect(events.at(-1)).toEqual({ type: 'reconnecting' });
		expect(room.joined).toBe(false);
		vi.advanceTimersByTime(1200);
		expect(sockets).toHaveLength(2);
		last(sockets).open();
		expect(last(sockets).messages[0]).toEqual({
			type: 'join',
			version: 0,
			displayName: 'Alex',
			rejoin: { participantId: PARTICIPANT, token: TOKEN }
		});
		// A failed attempt doubles the wait: 2 s, give or take a fifth.
		last(sockets).end();
		vi.advanceTimersByTime(1500);
		expect(sockets).toHaveLength(2);
		vi.advanceTimersByTime(1000);
		expect(sockets).toHaveLength(3);
	});

	it("waits a minute after the network's limit refused a socket", () => {
		const { sockets, room } = connection();
		room.start();
		last(sockets).open();
		last(sockets).receive(welcome);
		last(sockets).receive({ type: 'error', code: 'rateLimited' });
		last(sockets).end(4003);
		vi.advanceTimersByTime(40_000);
		expect(sockets).toHaveLength(1);
		vi.advanceTimersByTime(40_000);
		expect(sockets).toHaveLength(2);
	});

	it('joins again as a new participant when the room refuses the rejoin', () => {
		const { sockets, room } = connection();
		room.start();
		last(sockets).open();
		last(sockets).receive(welcome);
		last(sockets).end();
		vi.advanceTimersByTime(1200);
		last(sockets).open();
		last(sockets).receive({ type: 'error', code: 'rejoinRefused' });
		last(sockets).end(4006);
		expect(sockets).toHaveLength(3);
		last(sockets).open();
		expect(last(sockets).messages[0]).toEqual({ type: 'join', version: 0, displayName: 'Alex' });
	});

	it(`gives up on a first connection after ${String(FIRST_CONNECTION_ATTEMPTS)} attempts`, () => {
		const { sockets, events, room } = connection();
		room.start();
		for (let attempt = 0; attempt < FIRST_CONNECTION_ATTEMPTS; attempt++) {
			last(sockets).end();
			vi.advanceTimersByTime(10_000);
		}
		expect(sockets).toHaveLength(FIRST_CONNECTION_ATTEMPTS);
		expect(events).toEqual([{ type: 'ended', end: { kind: 'unreachable' } }]);
	});

	it("says why the room closed the socket as it reconnects: a request it couldn't store", () => {
		const { sockets, events, room } = connection();
		room.start();
		last(sockets).open();
		last(sockets).receive(welcome);
		last(sockets).receive({ type: 'error', code: 'unavailable' });
		last(sockets).end(4012);
		expect(events.at(-1)).toEqual({ type: 'reconnecting', code: 'unavailable' });
		vi.advanceTimersByTime(1200);
		expect(sockets).toHaveLength(2);
	});

	it('drops a socket whose keep-alives go unanswered, and reconnects', () => {
		const { sockets, events, room } = connection();
		room.start();
		last(sockets).open();
		last(sockets).receive(welcome);
		vi.advanceTimersByTime(KEEP_ALIVE_INTERVAL_MS * MAX_UNANSWERED_KEEP_ALIVES);
		expect(sockets[0]?.closed).toBe(false);
		vi.advanceTimersByTime(KEEP_ALIVE_INTERVAL_MS);
		expect(sockets[0]?.closed).toBe(true);
		expect(events.at(-1)).toEqual({ type: 'reconnecting' });
	});

	it('keeps a socket whose replies come late, as from a hidden window', () => {
		const { sockets, room } = connection();
		room.start();
		last(sockets).open();
		last(sockets).receive(welcome);
		for (let minute = 0; minute < 10; minute++) {
			// Throttled: the keep-alive goes once a minute, its reply arrives after it.
			vi.advanceTimersByTime(KEEP_ALIVE_INTERVAL_MS);
			last(sockets).receive('pong');
		}
		expect(sockets).toHaveLength(1);
		expect(last(sockets).closed).toBe(false);
	});

	it('sends only while joined', () => {
		const { sockets, room } = connection();
		room.start();
		expect(room.send({ type: 'clockSample', id: 1 })).toBe(false);
		last(sockets).open();
		last(sockets).receive(welcome);
		expect(room.send({ type: 'clockSample', id: 1 })).toBe(true);
		expect(last(sockets).messages.at(-1)).toEqual({ type: 'clockSample', id: 1 });
	});

	it('leaves: tells the room, closes, and never reconnects', () => {
		const { sockets, events, room } = connection();
		room.start();
		last(sockets).open();
		last(sockets).receive(welcome);
		room.leave();
		expect(last(sockets).messages.at(-1)).toEqual({ type: 'leave' });
		expect(last(sockets).closed).toBe(true);
		expect(events.at(-1)).toEqual({ type: 'ended', end: { kind: 'left' } });
		last(sockets).end(1000);
		vi.advanceTimersByTime(120_000);
		expect(sockets).toHaveLength(1);
	});
});
