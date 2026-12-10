/**
 * Tests of when an Android update may install: never while a room is open, never over an open
 * video in front, a paused one only in the background.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { mayInstallUpdate, type PlayerActivity } from './install-gate.ts';

const IDLE: PlayerActivity = { status: 'idle', paused: true };

describe('mayInstallUpdate', () => {
	it('installs when no video and no room is open, in front or in the background', () => {
		for (const status of ['idle', 'failed'] as const) {
			const player = { status, paused: true };
			expect(mayInstallUpdate({ player, roomOpen: false, hidden: false })).toBe(true);
			expect(mayInstallUpdate({ player, roomOpen: false, hidden: true })).toBe(true);
		}
	});

	it('never installs over an open video in front, even a paused one', () => {
		const at = (player: PlayerActivity) =>
			mayInstallUpdate({ player, roomOpen: false, hidden: false });
		expect(at({ status: 'playing', paused: true })).toBe(false);
		expect(at({ status: 'playing', paused: false })).toBe(false);
		expect(at({ status: 'loading', paused: true })).toBe(false);
	});

	it('installs over a paused video only once the app is in the background', () => {
		const at = (player: PlayerActivity) =>
			mayInstallUpdate({ player, roomOpen: false, hidden: true });
		expect(at({ status: 'playing', paused: true })).toBe(true);
		expect(at({ status: 'playing', paused: false })).toBe(false);
		expect(at({ status: 'loading', paused: true })).toBe(false);
	});

	it('never installs while a room is open, even with nothing playing or in the background', () => {
		for (const hidden of [false, true]) {
			expect(mayInstallUpdate({ player: IDLE, roomOpen: true, hidden })).toBe(false);
			expect(
				mayInstallUpdate({ player: { status: 'failed', paused: true }, roomOpen: true, hidden })
			).toBe(false);
			expect(
				mayInstallUpdate({ player: { status: 'playing', paused: true }, roomOpen: true, hidden })
			).toBe(false);
		}
	});
});
