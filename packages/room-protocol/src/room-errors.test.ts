/**
 * Tests of the room's error codes: every code and close code is pinned, since apps installed long
 * ago read them (AGENTS.md, Errors the app can read), and unknown codes read as `unknown`.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { readRoomErrorCode, ROOM_ERROR_CLOSE_CODES } from './room-errors.ts';

describe('ROOM_ERROR_CLOSE_CODES', () => {
	it('keeps every code and close code it ever had', () => {
		expect(ROOM_ERROR_CLOSE_CODES).toEqual({
			roomNotFound: 4000,
			roomFull: 4001,
			versionMismatch: 4002,
			rateLimited: 4003,
			capacityExhausted: 4004,
			roomEnded: 4005,
			rejoinRefused: 4006,
			invalidMessages: 4007,
			tooManyMessages: 4008,
			joinTimeout: 4009,
			presenceTimeout: 4010,
			replaced: 4011,
			unavailable: 4012
		});
	});

	it('gives each code its own close code, within the application range', () => {
		const closeCodes = Object.values(ROOM_ERROR_CLOSE_CODES);
		expect(new Set(closeCodes).size).toBe(closeCodes.length);
		for (const closeCode of closeCodes) {
			expect(closeCode).toBeGreaterThanOrEqual(4000);
			expect(closeCode).toBeLessThanOrEqual(4999);
		}
	});
});

describe('readRoomErrorCode', () => {
	it('reads known codes and maps the others to unknown', () => {
		expect(readRoomErrorCode('roomFull')).toBe('roomFull');
		expect(readRoomErrorCode('somethingNew')).toBe('unknown');
		expect(readRoomErrorCode('toString')).toBe('unknown');
	});
});
