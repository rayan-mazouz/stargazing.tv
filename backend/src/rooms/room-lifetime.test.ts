/**
 * Tests of a room's life: the sockets the presence check closes, what the alarm does with an empty
 * room, a full one, one whose sockets were lost, and one past its 24 hours, when a room is over,
 * and when the alarm runs next.
 * @module
 */

import { describe, expect, it } from 'vitest';
import {
	lifeAtAlarm,
	newRoomLife,
	nextAlarmAt,
	roomIsOver,
	socketExpiry
} from './room-lifetime.ts';

const HOUR = 3_600_000;

describe('socketExpiry', () => {
	it("closes a socket that hasn't joined after 30 s", () => {
		expect(
			socketExpiry({ connectedAt: 0, joined: false, lastKeepAliveAt: undefined }, 30_000)
		).toBeUndefined();
		expect(
			socketExpiry({ connectedAt: 0, joined: false, lastKeepAliveAt: undefined }, 30_001)
		).toBe('joinTimeout');
	});

	it('frees a participant 90 s after its last keep-alive, or its connection', () => {
		expect(
			socketExpiry({ connectedAt: 0, joined: true, lastKeepAliveAt: undefined }, 90_000)
		).toBeUndefined();
		expect(socketExpiry({ connectedAt: 0, joined: true, lastKeepAliveAt: undefined }, 90_001)).toBe(
			'presenceTimeout'
		);
		expect(
			socketExpiry({ connectedAt: 0, joined: true, lastKeepAliveAt: 60_000 }, 150_000)
		).toBeUndefined();
		expect(socketExpiry({ connectedAt: 0, joined: true, lastKeepAliveAt: 60_000 }, 150_001)).toBe(
			'presenceTimeout'
		);
	});
});

describe('lifeAtAlarm', () => {
	const life = newRoomLife(0);

	it('lives 24 hours', () => {
		expect(life.endsAt).toBe(24 * HOUR);
		expect(lifeAtAlarm(life, 3, 24 * HOUR - 1)).toEqual({ end: false, life: undefined });
		expect(lifeAtAlarm(life, 3, 24 * HOUR)).toEqual({ end: true });
	});

	it('ends a room nobody has been in for a minute, a room whose creator never came included', () => {
		expect(lifeAtAlarm(life, 0, 59_999)).toEqual({ end: false, life: undefined });
		expect(lifeAtAlarm(life, 0, 60_000)).toEqual({ end: true });
		const left = { ...life, lastConnectedAt: HOUR };
		expect(lifeAtAlarm(left, 0, HOUR + 59_999)).toEqual({ end: false, life: undefined });
		expect(lifeAtAlarm(left, 0, HOUR + 60_000)).toEqual({ end: true });
	});

	it('keeps a room someone is in, writing nothing', () => {
		expect(lifeAtAlarm({ ...life, occupied: true }, 1, HOUR)).toEqual({
			end: false,
			life: undefined
		});
	});

	it('starts the empty minute when the sockets were lost without a close', () => {
		expect(lifeAtAlarm({ ...life, occupied: true }, 0, HOUR)).toEqual({
			end: false,
			life: { ...life, occupied: false, lastConnectedAt: HOUR }
		});
	});
});

describe('roomIsOver', () => {
	const life = newRoomLife(0);

	it('is over past 24 hours, or empty for a minute, and not while anyone is connected', () => {
		expect(roomIsOver(life, 2, 24 * HOUR)).toBe(true);
		expect(roomIsOver(life, 0, 60_000)).toBe(true);
		expect(roomIsOver(life, 0, 59_999)).toBe(false);
		expect(roomIsOver(life, 1, 60_000)).toBe(false);
		expect(roomIsOver({ ...life, occupied: true }, 0, HOUR)).toBe(false);
	});
});

describe('nextAlarmAt', () => {
	const life = newRoomLife(0);

	it('runs in five minutes with participants, in one without', () => {
		expect(nextAlarmAt(life, 1, HOUR)).toBe(HOUR + 300_000);
		expect(nextAlarmAt(life, 8, HOUR)).toBe(HOUR + 300_000);
		expect(nextAlarmAt(life, 0, HOUR)).toBe(HOUR + 60_000);
	});

	it("never runs past the room's end", () => {
		expect(nextAlarmAt(life, 1, 24 * HOUR - 120_000)).toBe(24 * HOUR);
		expect(nextAlarmAt(life, 0, 24 * HOUR - 30_000)).toBe(24 * HOUR);
	});
});
