/**
 * Tests of the room socket's messages: what each side reads, the keep-alive kept outside the
 * protocol, a `join` of another version told apart from an invalid message, the size limit
 * checked before parsing, and `error` read whatever its code.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { KEEP_ALIVE_MESSAGE, KEEP_ALIVE_REPLY } from './keep-alive.ts';
import { MAX_MESSAGE_BYTES } from './limits.ts';
import { readParticipantMessage, readRoomMessage, ROOM_CHANGE_KINDS } from './messages.ts';

const PARTICIPANT = '0b6c3c1e-5f0a-4c8e-9d2a-7a1b2c3d4e5f';
const TOKEN = 'A'.repeat(43);

/** What `value`, sent by a participant as JSON, reads as. */
function fromParticipant(value: unknown): string {
	const result = readParticipantMessage(JSON.stringify(value));
	return result.kind === 'message' ? result.message.type : result.kind;
}

/** What `value`, sent by the room as JSON, reads as. */
function fromRoom(value: unknown): string {
	const result = readRoomMessage(JSON.stringify(value));
	return result.kind === 'message' ? result.message.type : result.kind;
}

const state = { speed: 1, playing: false, position: 0, at: 1_700_000_000_000 };

describe('readParticipantMessage', () => {
	it('reads every message a participant sends', () => {
		expect(fromParticipant({ type: 'join', version: 0, displayName: 'Alex' })).toBe('join');
		expect(
			fromParticipant({
				type: 'join',
				version: 0,
				displayName: 'Alex',
				rejoin: { participantId: PARTICIPANT, token: TOKEN }
			})
		).toBe('join');
		expect(fromParticipant({ type: 'request', requestNumber: 0, change: { kind: 'play' } })).toBe(
			'request'
		);
		expect(
			fromParticipant({
				type: 'request',
				requestNumber: 7,
				change: { kind: 'pause', position: 12.5 }
			})
		).toBe('request');
		expect(
			fromParticipant({
				type: 'request',
				requestNumber: Number.MAX_SAFE_INTEGER,
				change: { kind: 'media', media: { kind: 'episode', seriesId: 1, season: 0, episode: 3 } }
			})
		).toBe('request');
		expect(fromParticipant({ type: 'clockSample', id: 3 })).toBe('clockSample');
		expect(fromParticipant({ type: 'status', buffering: true, provider: 'Light' })).toBe('status');
		expect(fromParticipant({ type: 'leave' })).toBe('leave');
	});

	it('normalizes the display name of a join', () => {
		const result = readParticipantMessage(
			JSON.stringify({ type: 'join', version: 0, displayName: ' Zoé​ ' })
		);
		expect(
			result.kind === 'message' && result.message.type === 'join' && result.message.displayName
		).toBe('Zoé');
	});

	it('tells the keep-alive apart from messages', () => {
		expect(readParticipantMessage(KEEP_ALIVE_MESSAGE)).toEqual({ kind: 'keepAlive' });
	});

	it('tells a join of another version apart, whatever else it holds', () => {
		expect(readParticipantMessage(JSON.stringify({ type: 'join', version: 1, name: 'x' }))).toEqual(
			{
				kind: 'versionMismatch',
				version: 1
			}
		);
	});

	it.each([
		["text that isn't JSON", '{'],
		['an unknown type', JSON.stringify({ type: 'chat', text: 'hi' })],
		['an extra field', JSON.stringify({ type: 'leave', extra: 1 })],
		[
			'a negative position',
			JSON.stringify({ type: 'request', requestNumber: 0, change: { kind: 'seek', position: -1 } })
		],
		[
			'a position that is not finite',
			'{"type":"request","requestNumber":0,"change":{"kind":"seek","position":1e400}}'
		],
		[
			'a speed not offered',
			JSON.stringify({ type: 'request', requestNumber: 0, change: { kind: 'speed', speed: 3 } })
		],
		['a request without its number', JSON.stringify({ type: 'request', change: { kind: 'play' } })],
		[
			'a negative request number',
			JSON.stringify({ type: 'request', requestNumber: -1, change: { kind: 'play' } })
		],
		[
			'a request number that is not an integer',
			JSON.stringify({ type: 'request', requestNumber: 1.5, change: { kind: 'play' } })
		],
		[
			'a request number beyond the safe integers',
			JSON.stringify({ type: 'request', requestNumber: 2 ** 53, change: { kind: 'play' } })
		],
		['an empty display name', JSON.stringify({ type: 'join', version: 0, displayName: '​' })],
		[
			'a bad rejoin token',
			JSON.stringify({
				type: 'join',
				version: 0,
				displayName: 'A',
				rejoin: { participantId: PARTICIPANT, token: 'short' }
			})
		],
		[
			'a movie id of 0',
			JSON.stringify({
				type: 'request',
				requestNumber: 0,
				change: { kind: 'media', media: { kind: 'movie', id: 0 } }
			})
		],
		[
			'a provider name with markup',
			JSON.stringify({ type: 'status', buffering: false, provider: '<b>x</b>' })
		],
		['the keep-alive reply', KEEP_ALIVE_REPLY]
	])('refuses %s', (_case, text) => {
		expect(readParticipantMessage(text)).toEqual({ kind: 'invalid' });
	});

	it('refuses a message over the size limit before parsing it', () => {
		const padding = ' '.repeat(MAX_MESSAGE_BYTES);
		expect(readParticipantMessage(`{"type":"leave"}${padding}`)).toEqual({ kind: 'invalid' });
		// Within the limit in UTF-16 units, over it in UTF-8 bytes.
		const name = 'é'.repeat(MAX_MESSAGE_BYTES / 2);
		expect(
			readParticipantMessage(JSON.stringify({ type: 'join', version: 0, displayName: name }))
		).toEqual({
			kind: 'invalid'
		});
	});
});

describe('readRoomMessage', () => {
	const revised = { revision: 0, state };

	it('reads every message the room sends', () => {
		expect(
			fromRoom({
				type: 'welcome',
				participantId: PARTICIPANT,
				rejoinToken: TOKEN,
				revised,
				participants: [{ id: PARTICIPANT, displayName: 'Alex', buffering: false }]
			})
		).toBe('welcome');
		expect(
			fromRoom({
				type: 'state',
				revised: { revision: 4, changedBy: PARTICIPANT, change: 'pause', requestNumber: 2, state }
			})
		).toBe('state');
		expect(fromRoom({ type: 'participants', participants: [] })).toBe('participants');
		expect(fromRoom({ type: 'clockReply', id: 1, roomTime: 1_700_000_000_000 })).toBe('clockReply');
	});

	it('reads an error whatever its code', () => {
		expect(readRoomMessage(JSON.stringify({ type: 'error', code: 'roomFull' }))).toEqual({
			kind: 'message',
			message: { type: 'error', code: 'roomFull' }
		});
		expect(readRoomMessage(JSON.stringify({ type: 'error', code: 'newReason', more: 1 }))).toEqual({
			kind: 'message',
			message: { type: 'error', code: 'unknown' }
		});
	});

	it('tells the keep-alive reply apart', () => {
		expect(readRoomMessage(KEEP_ALIVE_REPLY)).toEqual({ kind: 'keepAlive' });
	});

	it("refuses a state with only part of what made it, read as the room's first or a request's", () => {
		const made = { changedBy: PARTICIPANT, change: 'pause', requestNumber: 2 } as const;
		for (const key of ['changedBy', 'change', 'requestNumber'] as const) {
			const partial = Object.fromEntries(Object.entries(made).filter(([name]) => name !== key));
			expect(fromRoom({ type: 'state', revised: { revision: 4, ...partial, state } }), key).toBe(
				'invalid'
			);
			expect(
				fromRoom({ type: 'state', revised: { revision: 4, [key]: made[key], state } }),
				key
			).toBe('invalid');
		}
		expect(fromRoom({ type: 'state', revised: { revision: 4, ...made, state } })).toBe('state');
		expect(fromRoom({ type: 'state', revised: { revision: 0, state } })).toBe('state');
	});

	it("refuses a first state past revision 0, and a request's state at revision 0", () => {
		const made = { changedBy: PARTICIPANT, change: 'pause', requestNumber: 2 } as const;
		expect(fromRoom({ type: 'state', revised: { revision: 4, state } })).toBe('invalid');
		expect(fromRoom({ type: 'state', revised: { revision: 0, ...made, state } })).toBe('invalid');
		expect(fromRoom({ type: 'state', revised: { revision: 1, ...made, state } })).toBe('state');
	});

	it('refuses more participants than a room holds', () => {
		const participant = { id: PARTICIPANT, displayName: 'A', buffering: false };
		expect(fromRoom({ type: 'participants', participants: Array(9).fill(participant) })).toBe(
			'invalid'
		);
	});
});

describe('ROOM_CHANGE_KINDS', () => {
	it('lists the kind of every change a request may carry', () => {
		const movie = { kind: 'movie', id: 1 };
		const changes = [
			{ kind: 'play' },
			{ kind: 'pause', position: 1 },
			{ kind: 'seek', position: 1 },
			{ kind: 'speed', speed: 1.5 },
			{ kind: 'provider', provider: 'Light' },
			{ kind: 'firstProvider', media: movie, provider: 'Light' },
			{ kind: 'media', media: movie, position: 10, playing: false, provider: 'Nebula' }
		];
		for (const change of changes) {
			expect(fromParticipant({ type: 'request', requestNumber: 0, change }), change.kind).toBe(
				'request'
			);
		}
		expect(changes.map((change) => change.kind)).toEqual(ROOM_CHANGE_KINDS);
	});
});
