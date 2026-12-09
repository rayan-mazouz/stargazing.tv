/**
 * Tests of the Room Durable Object over real sockets: joining and what it refuses (a room that
 * doesn't exist, another protocol version, a full room, a bad rejoin token), requests ordered with
 * revisions, clock replies, statuses, rejoining and being replaced, leaving, the keep-alive kept
 * outside the protocol, limits (invalid messages, flooding, size, the budgets of a socket and of
 * the room, kept across hibernation), hibernation and waking (a state
 * stored half-filled ends the room), the alarm (presence, the empty-room end, the 24-hour end,
 * everything deleted), and storage failing (the day's allowance spent, or anything else): refusals
 * the app can read, an end that is done again until everything is deleted, and a lost alarm
 * restored.
 * @module
 */

import { MAX_PARTICIPANTS, ROOM_ERROR_CLOSE_CODES } from '@stargazing/room-protocol';
import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import * as v from 'valibot';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	LIFE_KEY,
	MAX_KNOWN_PARTICIPANTS,
	STATE_KEY,
	storedStateSchema
} from '../src/rooms/room-records.ts';
import { createRoom, RoomSocket, roomStub } from './backend-client.ts';

/** Vitest's matchers, typed as what they match. */
const anyId: unknown = expect.stringMatching(/^[0-9a-f-]{36}$/u);
const anyToken: unknown = expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u);
const anyTime: unknown = expect.any(Number);

/** Each test's own network, so the per-network limits never meet. */
let network = 0;
function address(): string {
	network++;
	return `10.1.${String(Math.floor(network / 250))}.${String(network % 250)}`;
}

/** Moves every socket's connection time `milliseconds` into the past. */
async function ageSockets(code: string, milliseconds: number): Promise<void> {
	await runInDurableObject(roomStub(code), (_room, state) => {
		for (const socket of state.getWebSockets()) {
			const attachment: unknown = socket.deserializeAttachment();
			if (typeof attachment !== 'object' || attachment === null || !('connectedAt' in attachment))
				continue;
			const connectedAt = Number(attachment.connectedAt);
			socket.serializeAttachment({ ...attachment, connectedAt: connectedAt - milliseconds });
		}
	});
}

/** Rewrites the room's stored life with `change`, then evicts it so it reads it back on waking. */
async function rewriteLife(code: string, change: Record<string, number | boolean>): Promise<void> {
	const stub = roomStub(code);
	await runInDurableObject(stub, async (_room, state) => {
		const life: unknown = await state.storage.get(LIFE_KEY);
		if (typeof life !== 'object' || life === null) throw new Error('no life stored');
		await state.storage.put(LIFE_KEY, { ...life, ...change });
	});
	await evictDurableObject(stub);
}

/** The error a Durable Object's storage throws once the day's free allowance is spent. */
const SPENT = new Error('Exceeded allowed volume of rows written in Durable Objects free tier.');

/** Makes the room's storage `method` fail with `error`, until the test ends. */
async function failStorage(
	code: string,
	method: 'put' | 'deleteAll',
	error: Error = SPENT
): Promise<void> {
	await runInDurableObject(roomStub(code), (_room, state) => {
		vi.spyOn(state.storage, method).mockRejectedValue(error);
	});
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

/** Stops the clock the room reads at the current time, until `advance` moves it or the test ends. */
function freezeTime(): { advance: (milliseconds: number) => void } {
	vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
	return {
		advance: (milliseconds) => {
			vi.setSystemTime(Date.now() + milliseconds);
		}
	};
}

/** A request that seeks to `position`: a change each time `position` is new. */
function seek(requestNumber: number, position: number): Record<string, unknown> {
	return { type: 'request', requestNumber, change: { kind: 'seek', position } };
}

/** Waits until `socket` received the state of `revision`. */
async function untilRevision(socket: RoomSocket, revision: number): Promise<void> {
	while ((await socket.next('state')).revised.revision < revision);
}

/** Everything the room stores. */
async function stored(code: string): Promise<Map<string, unknown>> {
	return runInDurableObject(roomStub(code), (_room, state) => state.storage.list());
}

describe('joining', () => {
	it('refuses a room that was never created, writing nothing', async () => {
		const socket = await RoomSocket.open('7KQ2M9XD', address());
		expect(await socket.refusal()).toEqual({
			code: 'roomNotFound',
			closeCode: ROOM_ERROR_CLOSE_CODES.roomNotFound
		});
		expect((await stored('7KQ2M9XD')).size).toBe(0);
		expect(
			await runInDurableObject(roomStub('7KQ2M9XD'), (_room, state) => state.storage.getAlarm())
		).toBeNull();
	});

	it('welcomes a participant with its id, rejoin token, the state and the participants', async () => {
		const code = await createRoom(address());
		const { welcome } = await RoomSocket.join(code, address(), ' Alex​ ');
		expect(welcome).toEqual({
			type: 'welcome',
			participantId: anyId,
			rejoinToken: anyToken,
			revised: {
				revision: 0,
				state: { speed: 1, playing: false, position: 0, at: anyTime }
			},
			participants: [{ id: welcome.participantId, displayName: 'Alex', buffering: false }]
		});
	});

	it('tells the others who joined', async () => {
		const code = await createRoom(address());
		const first = await RoomSocket.join(code, address(), 'Alex');
		const second = await RoomSocket.join(code, address(), 'Sam');
		expect(second.welcome.participants.map((participant) => participant.displayName)).toEqual([
			'Alex',
			'Sam'
		]);
		const participants = await first.socket.next('participants');
		expect(participants.participants.map((participant) => participant.displayName)).toEqual([
			'Alex',
			'Sam'
		]);
	});

	it('refuses another protocol version, whatever its join holds', async () => {
		const code = await createRoom(address());
		const socket = await RoomSocket.open(code, address());
		socket.send({ type: 'join', version: 1, somethingNew: true });
		expect(await socket.refusal()).toEqual({ code: 'versionMismatch', closeCode: 4002 });
	});

	it(`refuses a participant beyond ${String(MAX_PARTICIPANTS)}`, async () => {
		const code = await createRoom(address());
		const network = address();
		for (let index = 0; index < MAX_PARTICIPANTS; index++)
			await RoomSocket.join(code, network, `P${String(index)}`);
		const socket = await RoomSocket.open(code, network);
		socket.send({ type: 'join', version: 0, displayName: 'Late' });
		expect(await socket.refusal()).toEqual({ code: 'roomFull', closeCode: 4001 });
	});

	it('refuses a second join on the same socket as an invalid message', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		for (let index = 0; index < 10; index++)
			socket.send({ type: 'join', version: 0, displayName: 'Again' });
		expect(await socket.refusal()).toEqual({ code: 'invalidMessages', closeCode: 4007 });
	});
});

describe('requests', () => {
	it('applies each request, sending the next revision to everyone with who made it', async () => {
		const code = await createRoom(address());
		const alex = await RoomSocket.join(code, address(), 'Alex');
		const sam = await RoomSocket.join(code, address(), 'Sam');
		alex.socket.send({
			type: 'request',
			requestNumber: 0,
			change: { kind: 'media', media: { kind: 'movie', id: 550 }, playing: false, position: 12 }
		});
		for (const socket of [alex.socket, sam.socket]) {
			const { revised } = await socket.next('state');
			expect(revised).toEqual({
				revision: 1,
				changedBy: alex.welcome.participantId,
				change: 'media',
				requestNumber: 0,
				state: {
					media: { kind: 'movie', id: 550 },
					speed: 1,
					playing: false,
					position: 12,
					at: anyTime
				}
			});
		}
		sam.socket.send({ type: 'request', requestNumber: 4, change: { kind: 'play' } });
		sam.socket.send({ type: 'request', requestNumber: 5, change: { kind: 'pause', position: 30 } });
		const played = await alex.socket.next('state');
		const paused = await alex.socket.next('state');
		expect(played.revised).toMatchObject({
			revision: 2,
			change: 'play',
			requestNumber: 4,
			state: { playing: true }
		});
		expect(paused.revised).toMatchObject({
			revision: 3,
			changedBy: sam.welcome.participantId,
			requestNumber: 5,
			state: { playing: false, position: 30 }
		});
	});

	it('sends nothing for a request that changes nothing', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		socket.send({
			type: 'request',
			requestNumber: 0,
			change: { kind: 'firstProvider', media: { kind: 'movie', id: 1 }, provider: 'Light' }
		});
		socket.send({ type: 'clockSample', id: 1 });
		expect((await socket.next('clockReply')).id).toBe(1);
	});

	it('answers a request that changed nothing with the number of the next one that did', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		socket.send({ type: 'request', requestNumber: 0, change: { kind: 'play' } });
		socket.send({ type: 'request', requestNumber: 1, change: { kind: 'play' } });
		socket.send({ type: 'request', requestNumber: 2, change: { kind: 'speed', speed: 1.5 } });
		const first = await socket.next('state');
		const second = await socket.next('state');
		expect(first.revised).toMatchObject({ revision: 1, requestNumber: 0 });
		expect(second.revised).toMatchObject({ revision: 2, change: 'speed', requestNumber: 2 });
	});

	it('refuses a request without its number as invalid', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		for (let index = 0; index < 10; index++)
			socket.send({ type: 'request', change: { kind: 'play' } });
		expect(await socket.refusal()).toEqual({ code: 'invalidMessages', closeCode: 4007 });
	});

	it('gives a new joiner the latest state', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		socket.send({ type: 'request', requestNumber: 0, change: { kind: 'speed', speed: 1.5 } });
		await socket.next('state');
		const late = await RoomSocket.join(code, address(), 'Late');
		expect(late.welcome.revised.revision).toBe(1);
		expect(late.welcome.revised.state.speed).toBe(1.5);
	});

	it("answers clock samples with the room's clock", async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		const before = Date.now();
		socket.send({ type: 'clockSample', id: 7 });
		const reply = await socket.next('clockReply');
		expect(reply.id).toBe(7);
		expect(reply.roomTime).toBeGreaterThanOrEqual(before);
	});

	it('shares statuses with everyone', async () => {
		const code = await createRoom(address());
		const alex = await RoomSocket.join(code, address(), 'Alex');
		const sam = await RoomSocket.join(code, address(), 'Sam');
		await alex.socket.next('participants');
		sam.socket.send({ type: 'status', buffering: true, provider: 'Nebula' });
		const { participants } = await alex.socket.next('participants');
		expect(participants[1]).toEqual({
			id: sam.welcome.participantId,
			displayName: 'Sam',
			buffering: true,
			provider: 'Nebula'
		});
	});

	it('treats any message before joining as invalid', async () => {
		const code = await createRoom(address());
		const socket = await RoomSocket.open(code, address());
		for (let index = 0; index < 10; index++)
			socket.send({ type: 'request', requestNumber: index, change: { kind: 'play' } });
		expect(await socket.refusal()).toEqual({ code: 'invalidMessages', closeCode: 4007 });
	});
});

describe('rejoining and leaving', () => {
	it('lets a participant back with its token, as the same participant', async () => {
		const code = await createRoom(address());
		const first = await RoomSocket.join(code, address());
		first.socket.close();
		await first.socket.closed;
		const socket = await RoomSocket.open(code, address());
		socket.send({
			type: 'join',
			version: 0,
			displayName: 'Alex again',
			rejoin: { participantId: first.welcome.participantId, token: first.welcome.rejoinToken }
		});
		const welcome = await socket.next('welcome');
		expect(welcome.participantId).toBe(first.welcome.participantId);
		expect(welcome.rejoinToken).toBe(first.welcome.rejoinToken);
		expect(welcome.participants).toEqual([
			{ id: first.welcome.participantId, displayName: 'Alex again', buffering: false }
		]);
	});

	it("refuses a token that doesn't match", async () => {
		const code = await createRoom(address());
		const first = await RoomSocket.join(code, address());
		const socket = await RoomSocket.open(code, address());
		socket.send({
			type: 'join',
			version: 0,
			displayName: 'Mallory',
			rejoin: { participantId: first.welcome.participantId, token: 'B'.repeat(43) }
		});
		expect(await socket.refusal()).toEqual({ code: 'rejoinRefused', closeCode: 4006 });
	});

	it('replaces the socket of a participant who rejoins on another', async () => {
		const code = await createRoom(address());
		const first = await RoomSocket.join(code, address());
		const socket = await RoomSocket.open(code, address());
		socket.send({
			type: 'join',
			version: 0,
			displayName: 'Alex',
			rejoin: { participantId: first.welcome.participantId, token: first.welcome.rejoinToken }
		});
		expect(await first.socket.refusal()).toEqual({ code: 'replaced', closeCode: 4011 });
		expect((await socket.next('welcome')).participants).toHaveLength(1);
	});

	it('keeps the socket of a participant whose rejoin on another fails to be stored', async () => {
		const code = await createRoom(address());
		const first = await RoomSocket.join(code, address());
		await failStorage(code, 'put', new Error('Network connection lost.'));
		const socket = await RoomSocket.open(code, address());
		socket.send({
			type: 'join',
			version: 0,
			displayName: 'Alex',
			rejoin: { participantId: first.welcome.participantId, token: first.welcome.rejoinToken }
		});
		expect(await socket.refusal()).toEqual({ code: 'unavailable', closeCode: 4012 });
		first.socket.send({ type: 'clockSample', id: 5 });
		expect((await first.socket.next('clockReply')).id).toBe(5);
	});

	it(`forgets the participant who left longest ago beyond ${String(MAX_KNOWN_PARTICIPANTS)}, never one connected`, async () => {
		const code = await createRoom(address());
		const stays = await RoomSocket.join(code, address(), 'Stays');
		const leaves = async (name: string): Promise<{ id: string; token: string }> => {
			const { socket, welcome } = await RoomSocket.join(code, address(), name);
			socket.send({ type: 'leave' });
			await socket.closed;
			return { id: welcome.participantId, token: welcome.rejoinToken };
		};
		const oldest = await leaves('Oldest');
		const next = await leaves('Next');
		for (let index = 0; index < MAX_KNOWN_PARTICIPANTS - 3; index++) {
			await leaves(`P${String(index)}`);
		}
		// The room knows 32: Stays, Oldest, Next and 29 others. One more forgets Oldest.
		const rejoin = async (known: { id: string; token: string }): Promise<RoomSocket> => {
			const socket = await RoomSocket.open(code, address());
			socket.send({
				type: 'join',
				version: 0,
				displayName: 'Back',
				rejoin: { participantId: known.id, token: known.token }
			});
			return socket;
		};
		const kept = await rejoin(oldest);
		expect((await kept.next('welcome')).participantId).toBe(oldest.id);
		kept.send({ type: 'leave' });
		await kept.closed;
		await leaves('Newest');
		expect(await (await rejoin(next)).refusal()).toEqual({
			code: 'rejoinRefused',
			closeCode: 4006
		});
		const connected = await rejoin({
			id: stays.welcome.participantId,
			token: stays.welcome.rejoinToken
		});
		expect((await connected.next('welcome')).participantId).toBe(stays.welcome.participantId);
		expect(await stays.socket.refusal()).toEqual({ code: 'replaced', closeCode: 4011 });
	});

	it('frees the place of a participant who leaves, and tells the others', async () => {
		const code = await createRoom(address());
		const alex = await RoomSocket.join(code, address(), 'Alex');
		const sam = await RoomSocket.join(code, address(), 'Sam');
		await alex.socket.next('participants');
		sam.socket.send({ type: 'leave' });
		expect((await sam.socket.closed).code).toBe(1000);
		expect(
			(await alex.socket.next('participants')).participants.map(
				(participant) => participant.displayName
			)
		).toEqual(['Alex']);
		// Told once, though the close handshake follows the room's own close.
		alex.socket.send({ type: 'clockSample', id: 9 });
		const frame: unknown = JSON.parse(await alex.socket.nextFrame());
		expect(frame).toMatchObject({ type: 'clockReply', id: 9 });
	});
});

describe('limits', () => {
	it('never counts the keep-alive, answered without our code', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		for (let index = 0; index < 40; index++) {
			socket.send('ping');
			expect(await socket.nextFrame()).toBe('pong');
		}
		socket.send({ type: 'clockSample', id: 1 });
		expect((await socket.next('clockReply')).id).toBe(1);
	});

	it('closes a socket that keeps sending invalid messages', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		for (let index = 0; index < 9; index++) socket.send('{"type":"chat"}');
		socket.send({ type: 'clockSample', id: 2 });
		expect((await socket.next('clockReply')).id).toBe(2);
		socket.send('not json');
		expect(await socket.refusal()).toEqual({ code: 'invalidMessages', closeCode: 4007 });
	});

	it('counts a message over 16 KiB as invalid, without reading it', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		const oversized = JSON.stringify({
			type: 'status',
			buffering: false,
			padding: 'x'.repeat(17 * 1024)
		});
		for (let index = 0; index < 10; index++) socket.send(oversized);
		expect(await socket.refusal()).toEqual({ code: 'invalidMessages', closeCode: 4007 });
	});

	it("keeps a socket's message budget across hibernation, filling it again at 1 a second", async () => {
		const time = freezeTime();
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		// The join was the first of 30.
		for (let index = 0; index < 29; index++) socket.send({ type: 'clockSample', id: index });
		for (let index = 0; index < 29; index++) await socket.next('clockReply');
		await evictDurableObject(roomStub(code));
		time.advance(1000);
		socket.send({ type: 'clockSample', id: 100 });
		expect((await socket.next('clockReply')).id).toBe(100);
		socket.send({ type: 'clockSample', id: 101 });
		expect(await socket.refusal()).toEqual({ code: 'tooManyMessages', closeCode: 4008 });
	});

	it('closes a socket that spends its request budget, kept across hibernation', async () => {
		const time = freezeTime();
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		for (let index = 0; index < 20; index++) socket.send(seek(index, index + 1));
		await untilRevision(socket, 20);
		await evictDurableObject(roomStub(code));
		time.advance(2000);
		socket.send(seek(20, 100));
		expect((await socket.next('state')).revised.revision).toBe(21);
		socket.send(seek(21, 200));
		expect(await socket.refusal()).toEqual({ code: 'tooManyMessages', closeCode: 4008 });
	});

	it("closes the socket whose change finds the room's change budget spent", async () => {
		const time = freezeTime();
		const code = await createRoom(address());
		const participants: RoomSocket[] = [];
		for (let index = 0; index < 5; index++) {
			const { socket } = await RoomSocket.join(code, address(), `P${String(index)}`);
			participants.push(socket);
		}
		for (const [participant, socket] of participants.entries()) {
			for (let index = 0; index < 20; index++)
				socket.send(seek(index, participant * 100 + index + 1));
			await untilRevision(socket, (participant + 1) * 20);
		}
		await evictDurableObject(roomStub(code));
		const late = await RoomSocket.join(code, address(), 'Late');
		late.socket.send(seek(0, 1000));
		expect(await late.socket.refusal()).toEqual({ code: 'tooManyMessages', closeCode: 4008 });
		time.advance(10_000);
		const later = await RoomSocket.join(code, address(), 'Later');
		later.socket.send(seek(0, 2000));
		expect((await later.socket.next('state')).revised).toMatchObject({
			revision: 101,
			state: { position: 2000 }
		});
	});

	it("spends nothing of the room's change budget on a request that changes nothing", async () => {
		freezeTime();
		const code = await createRoom(address());
		const first = await RoomSocket.join(code, address(), 'Alex');
		const second = await RoomSocket.join(code, address(), 'Sam');
		// The room plays nothing yet: a first provider changes nothing.
		const firstProvider = (requestNumber: number): Record<string, unknown> => ({
			type: 'request',
			requestNumber,
			change: { kind: 'firstProvider', media: { kind: 'movie', id: 1 }, provider: 'Light' }
		});
		for (let index = 0; index < 20; index++) first.socket.send(firstProvider(index));
		for (let index = 0; index < 20; index++) second.socket.send(firstProvider(index));
		second.socket.send({ type: 'clockSample', id: 1 });
		expect((await second.socket.next('clockReply')).id).toBe(1);
		const state = v.parse(storedStateSchema, (await stored(code)).get(STATE_KEY));
		expect(state.revised.revision).toBe(0);
		expect(state.changes.tokens).toBe(100);
	});

	it('closes a socket that floods the room', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		for (let index = 0; index < 60; index++) socket.send({ type: 'clockSample', id: index });
		const error = await socket.next('error');
		expect(error.code).toBe('tooManyMessages');
		expect((await socket.closed).code).toBe(4008);
	});
});

describe('hibernation', () => {
	it('keeps the participants, the state and the sockets across hibernation', async () => {
		const code = await createRoom(address());
		const alex = await RoomSocket.join(code, address(), 'Alex');
		const sam = await RoomSocket.join(code, address(), 'Sam');
		await alex.socket.next('participants');
		alex.socket.send({ type: 'request', requestNumber: 0, change: { kind: 'seek', position: 42 } });
		await sam.socket.next('state');
		await alex.socket.next('state');
		await evictDurableObject(roomStub(code));
		sam.socket.send({ type: 'request', requestNumber: 0, change: { kind: 'play' } });
		const { revised } = await alex.socket.next('state');
		expect(revised).toMatchObject({
			revision: 2,
			changedBy: sam.welcome.participantId,
			state: { position: 42 }
		});
		sam.socket.send({ type: 'status', buffering: true });
		const { participants } = await alex.socket.next('participants');
		expect(
			participants.map((participant) => [participant.displayName, participant.buffering])
		).toEqual([
			['Alex', false],
			['Sam', true]
		]);
	});

	it('ends a room whose stored state carries only part of what made it, on waking', async () => {
		const code = await createRoom(address());
		const { welcome } = await RoomSocket.join(code, address());
		const stub = roomStub(code);
		await runInDurableObject(stub, async (_room, state) => {
			const stored = v.parse(storedStateSchema, await state.storage.get(STATE_KEY));
			const revised = { ...stored.revised, changedBy: welcome.participantId };
			await state.storage.put(STATE_KEY, { ...stored, revised });
		});
		await evictDurableObject(stub);
		const late = await RoomSocket.open(code, address());
		expect(await late.refusal()).toEqual({ code: 'roomNotFound', closeCode: 4000 });
		expect((await stored(code)).size).toBe(0);
	});
});

describe('the alarm', () => {
	it("runs every minute from the room's creation", async () => {
		const code = await createRoom(address());
		const alarm = await runInDurableObject(roomStub(code), (_room, state) =>
			state.storage.getAlarm()
		);
		expect(alarm).toBeGreaterThan(Date.now());
		expect(alarm).toBeLessThanOrEqual(Date.now() + 60_000);
	});

	it('frees the place of a participant whose keep-alives stopped', async () => {
		const code = await createRoom(address());
		const alex = await RoomSocket.join(code, address(), 'Alex');
		await ageSockets(code, 91_000);
		const sam = await RoomSocket.join(code, address(), 'Sam');
		expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
		expect(await alex.socket.refusal()).toEqual({ code: 'presenceTimeout', closeCode: 4010 });
		const { participants } = await sam.socket.next('participants');
		expect(participants.map((participant) => participant.displayName)).toEqual(['Sam']);
	});

	it('keeps a participant whose keep-alives arrive', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		await ageSockets(code, 91_000);
		socket.send('ping');
		expect(await socket.nextFrame()).toBe('pong');
		await runDurableObjectAlarm(roomStub(code));
		socket.send({ type: 'clockSample', id: 3 });
		expect((await socket.next('clockReply')).id).toBe(3);
	});

	it('closes a socket that never joined', async () => {
		const code = await createRoom(address());
		const socket = await RoomSocket.open(code, address());
		await ageSockets(code, 31_000);
		await runDurableObjectAlarm(roomStub(code));
		expect(await socket.refusal()).toEqual({ code: 'joinTimeout', closeCode: 4009 });
	});

	it('ends a room nobody has been in for a minute, deleting everything', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		socket.close();
		await socket.closed;
		await runDurableObjectAlarm(roomStub(code));
		expect((await stored(code)).size).toBeGreaterThan(0);
		await rewriteLife(code, { lastConnectedAt: Date.now() - 60_000 });
		await runDurableObjectAlarm(roomStub(code));
		expect((await stored(code)).size).toBe(0);
		expect(
			await runInDurableObject(roomStub(code), (_room, state) => state.storage.getAlarm())
		).toBeNull();
		const late = await RoomSocket.open(code, address());
		expect(await late.refusal()).toEqual({ code: 'roomNotFound', closeCode: 4000 });
	});

	it('lets a socket opened just before the empty minute ended join', async () => {
		const code = await createRoom(address());
		const socket = await RoomSocket.open(code, address());
		await rewriteLife(code, { lastConnectedAt: Date.now() - 60_000 });
		socket.send({ type: 'join', version: 0, displayName: 'Alex' });
		expect((await socket.next('welcome')).participants).toHaveLength(1);
	});

	it('keeps an empty room a socket is joining, at its alarm', async () => {
		const code = await createRoom(address());
		const socket = await RoomSocket.open(code, address());
		await rewriteLife(code, { lastConnectedAt: Date.now() - 60_000 });
		expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
		socket.send({ type: 'join', version: 0, displayName: 'Alex' });
		expect((await socket.next('welcome')).participants).toHaveLength(1);
	});

	it('ends an empty room at the alarm that closes the socket that never joined', async () => {
		const code = await createRoom(address());
		const socket = await RoomSocket.open(code, address());
		await ageSockets(code, 31_000);
		await rewriteLife(code, { lastConnectedAt: Date.now() - 60_000 });
		await runDurableObjectAlarm(roomStub(code));
		expect(await socket.refusal()).toEqual({ code: 'joinTimeout', closeCode: 4009 });
		expect((await stored(code)).size).toBe(0);
	});

	it('ends a room whose creator never connected', async () => {
		const code = await createRoom(address());
		await rewriteLife(code, {
			lastConnectedAt: Date.now() - 60_000,
			createdAt: Date.now() - 60_000
		});
		await runDurableObjectAlarm(roomStub(code));
		expect((await stored(code)).size).toBe(0);
	});

	it('starts the empty-room minute when the runtime lost the sockets without a close', async () => {
		const code = await createRoom(address());
		await rewriteLife(code, { occupied: true, lastConnectedAt: Date.now() - 3_600_000 });
		await runDurableObjectAlarm(roomStub(code));
		expect((await stored(code)).size).toBeGreaterThan(0);
	});

	it('ends every room after 24 hours, telling everyone in it', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		await rewriteLife(code, { endsAt: Date.now() - 1 });
		await runDurableObjectAlarm(roomStub(code));
		expect(await socket.refusal()).toEqual({ code: 'roomEnded', closeCode: 4005 });
		expect((await stored(code)).size).toBe(0);
	});
});

describe('storage failing', () => {
	it("refuses a join with capacityExhausted once the day's allowance is spent", async () => {
		const code = await createRoom(address());
		await failStorage(code, 'put');
		const socket = await RoomSocket.open(code, address());
		socket.send({ type: 'join', version: 0, displayName: 'Alex' });
		expect(await socket.refusal()).toEqual({ code: 'capacityExhausted', closeCode: 4004 });
	});

	it('refuses a join with unavailable when storage fails otherwise', async () => {
		const code = await createRoom(address());
		await failStorage(code, 'put', new Error('Network connection lost.'));
		const socket = await RoomSocket.open(code, address());
		socket.send({ type: 'join', version: 0, displayName: 'Alex' });
		expect(await socket.refusal()).toEqual({ code: 'unavailable', closeCode: 4012 });
	});

	it("tells everyone capacityExhausted when a request can't be stored", async () => {
		const code = await createRoom(address());
		const alex = await RoomSocket.join(code, address(), 'Alex');
		const sam = await RoomSocket.join(code, address(), 'Sam');
		await failStorage(code, 'put');
		alex.socket.send({ type: 'request', requestNumber: 0, change: { kind: 'play' } });
		for (const socket of [alex.socket, sam.socket]) {
			expect(await socket.refusal()).toEqual({ code: 'capacityExhausted', closeCode: 4004 });
		}
	});

	it('ends the room again at the next alarm when deleting it failed', async () => {
		const code = await createRoom(address());
		await rewriteLife(code, { endsAt: Date.now() - 1 });
		await failStorage(code, 'deleteAll');
		await runDurableObjectAlarm(roomStub(code));
		expect((await stored(code)).size).toBeGreaterThan(0);
		const alarm = await runInDurableObject(roomStub(code), (_room, state) =>
			state.storage.getAlarm()
		);
		expect(alarm).toBeGreaterThan(Date.now());
		vi.restoreAllMocks();
		expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
		expect((await stored(code)).size).toBe(0);
		expect(
			await runInDurableObject(roomStub(code), (_room, state) => state.storage.getAlarm())
		).toBeNull();
	});

	it('schedules an alarm to end the room again when a message ended it and deleting failed', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		await runInDurableObject(roomStub(code), (_room, state) => state.storage.deleteAlarm());
		await rewriteLife(code, { endsAt: Date.now() - 1 });
		await failStorage(code, 'deleteAll');
		socket.send({ type: 'clockSample', id: 1 });
		expect(await socket.refusal()).toEqual({ code: 'roomEnded', closeCode: 4005 });
		expect((await stored(code)).size).toBeGreaterThan(0);
		const alarm = await runInDurableObject(roomStub(code), (_room, state) =>
			state.storage.getAlarm()
		);
		expect(alarm).toBeGreaterThan(Date.now());
		expect(alarm).toBeLessThanOrEqual(Date.now() + 60_000);
		vi.restoreAllMocks();
		expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
		expect((await stored(code)).size).toBe(0);
		expect(
			await runInDurableObject(roomStub(code), (_room, state) => state.storage.getAlarm())
		).toBeNull();
	});

	it('restores a lost alarm when a socket opens, so the room ends as usual', async () => {
		const code = await createRoom(address());
		await runInDurableObject(roomStub(code), (_room, state) => state.storage.deleteAlarm());
		await rewriteLife(code, { occupied: true, lastConnectedAt: Date.now() - 3_600_000 });
		const { socket } = await RoomSocket.join(code, address());
		const alarm = await runInDurableObject(roomStub(code), (_room, state) =>
			state.storage.getAlarm()
		);
		expect(alarm).toBeGreaterThan(Date.now());
		expect(alarm).toBeLessThanOrEqual(Date.now() + 60_000);
		socket.close();
		await socket.closed;
		await rewriteLife(code, { lastConnectedAt: Date.now() - 60_000 });
		expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
		expect((await stored(code)).size).toBe(0);
		expect(
			await runInDurableObject(roomStub(code), (_room, state) => state.storage.getAlarm())
		).toBeNull();
	});

	it('restores an alarm lost while a participant was in the room, as the last one leaves', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		await runInDurableObject(roomStub(code), (_room, state) => state.storage.deleteAlarm());
		socket.send({ type: 'leave' });
		expect((await socket.closed).code).toBe(1000);
		const alarm = await runInDurableObject(roomStub(code), (_room, state) =>
			state.storage.getAlarm()
		);
		expect(alarm).toBeGreaterThan(Date.now());
		expect(alarm).toBeLessThanOrEqual(Date.now() + 60_000);
		await rewriteLife(code, { lastConnectedAt: Date.now() - 60_000 });
		expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
		expect((await stored(code)).size).toBe(0);
		expect(
			await runInDurableObject(roomStub(code), (_room, state) => state.storage.getAlarm())
		).toBeNull();
	});

	it('restores a lost alarm when a participant leaves while a silent one still looks connected', async () => {
		const code = await createRoom(address());
		const alex = await RoomSocket.join(code, address(), 'Alex');
		// Alex's client vanished without a close: no keep-alive for longer than presence allows.
		await ageSockets(code, 91_000);
		const sam = await RoomSocket.join(code, address(), 'Sam');
		await runInDurableObject(roomStub(code), (_room, state) => state.storage.deleteAlarm());
		sam.socket.send({ type: 'leave' });
		expect((await sam.socket.closed).code).toBe(1000);
		const alarm = await runInDurableObject(roomStub(code), (_room, state) =>
			state.storage.getAlarm()
		);
		expect(alarm).toBeGreaterThan(Date.now());
		expect(alarm).toBeLessThanOrEqual(Date.now() + 60_000);
		expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
		expect(await alex.socket.refusal()).toEqual({ code: 'presenceTimeout', closeCode: 4010 });
		await rewriteLife(code, { lastConnectedAt: Date.now() - 60_000 });
		expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
		expect((await stored(code)).size).toBe(0);
		expect(
			await runInDurableObject(roomStub(code), (_room, state) => state.storage.getAlarm())
		).toBeNull();
	});

	it('keeps the scheduled alarm when a socket opens', async () => {
		const code = await createRoom(address());
		const scheduled = await runInDurableObject(roomStub(code), (_room, state) =>
			state.storage.getAlarm()
		);
		await RoomSocket.join(code, address());
		expect(
			await runInDurableObject(roomStub(code), (_room, state) => state.storage.getAlarm())
		).toBe(scheduled);
	});

	it('ends a room that is over on a socket or a message, its alarm lost', async () => {
		const code = await createRoom(address());
		const { socket } = await RoomSocket.join(code, address());
		await runInDurableObject(roomStub(code), (_room, state) => state.storage.deleteAlarm());
		await rewriteLife(code, { endsAt: Date.now() - 1 });
		socket.send({ type: 'clockSample', id: 1 });
		expect(await socket.refusal()).toEqual({ code: 'roomEnded', closeCode: 4005 });
		expect((await stored(code)).size).toBe(0);

		const empty = await createRoom(address());
		await runInDurableObject(roomStub(empty), (_room, state) => state.storage.deleteAlarm());
		await rewriteLife(empty, { lastConnectedAt: Date.now() - 60_000 });
		const late = await RoomSocket.open(empty, address());
		expect(await late.refusal()).toEqual({ code: 'roomNotFound', closeCode: 4000 });
		expect((await stored(empty)).size).toBe(0);
	});
});
