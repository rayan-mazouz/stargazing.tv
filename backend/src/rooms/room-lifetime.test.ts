/**
 * Tests of a room's life: the sockets the presence check closes, and what the alarm does with an
 * empty room, a full one, one whose sockets were lost, and one past its 24 hours.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { lifeAtAlarm, newRoomLife, socketExpiry } from './room-lifetime.ts';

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
