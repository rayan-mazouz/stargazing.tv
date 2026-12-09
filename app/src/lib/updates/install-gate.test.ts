/**
 * Tests of when an Android update may install: never over an open video in front, a paused one
 * only in the background.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { mayInstallUpdate } from './install-gate.ts';

describe('mayInstallUpdate', () => {
	it('installs when no video is open, in front or in the background', () => {
		for (const status of ['idle', 'failed'] as const) {
			expect(mayInstallUpdate({ status, paused: true }, false)).toBe(true);
			expect(mayInstallUpdate({ status, paused: true }, true)).toBe(true);
		}
	});

	it('never installs over an open video in front, even a paused one', () => {
		expect(mayInstallUpdate({ status: 'playing', paused: true }, false)).toBe(false);
		expect(mayInstallUpdate({ status: 'playing', paused: false }, false)).toBe(false);
		expect(mayInstallUpdate({ status: 'loading', paused: true }, false)).toBe(false);
	});

	it('installs over a paused video only once the app is in the background', () => {
		expect(mayInstallUpdate({ status: 'playing', paused: true }, true)).toBe(true);
		expect(mayInstallUpdate({ status: 'playing', paused: false }, true)).toBe(false);
		expect(mayInstallUpdate({ status: 'loading', paused: true }, true)).toBe(false);
	});
});
