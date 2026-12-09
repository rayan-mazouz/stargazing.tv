/**
 * Tests of when Back asks before leaving a room: only in a room, and only when it would leave the
 * player's page or the app.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { backAsksFirst } from './room-back.ts';

describe('backAsksFirst', () => {
	it('asks in a room when Back leaves the player or the app', () => {
		expect(backAsksFirst({ inRoom: true, onPlayerPage: true, leavesApp: false })).toBe(true);
		expect(backAsksFirst({ inRoom: true, onPlayerPage: false, leavesApp: true })).toBe(true);
	});

	it('goes on elsewhere in a room, and anywhere outside one', () => {
		expect(backAsksFirst({ inRoom: true, onPlayerPage: false, leavesApp: false })).toBe(false);
		expect(backAsksFirst({ inRoom: false, onPlayerPage: true, leavesApp: true })).toBe(false);
	});
});
