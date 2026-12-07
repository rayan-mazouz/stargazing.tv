/**
 * Tests of the first start's screen-border check: which first inputs show the setup.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { offersScreenBorderSetup } from './screen-border-check.ts';

describe('offersScreenBorderSetup', () => {
	it("shows the setup for a controller's direction or select", () => {
		expect(offersScreenBorderSetup({ kind: 'gamepad', action: 'down' }, true)).toBe(true);
		expect(offersScreenBorderSetup({ kind: 'gamepad', action: 'select' }, false)).toBe(true);
	});

	it("shows it for a remote's keys, on a device without a pointing device", () => {
		expect(offersScreenBorderSetup({ kind: 'keys', action: 'right' }, false)).toBe(true);
		expect(offersScreenBorderSetup({ kind: 'keys', action: 'select' }, false)).toBe(true);
	});

	it('leaves out keyboards next to a mouse or a touch screen', () => {
		expect(offersScreenBorderSetup({ kind: 'keys', action: 'up' }, true)).toBe(false);
	});

	it('leaves out the pointer and other actions', () => {
		expect(offersScreenBorderSetup({ kind: 'pointer' }, false)).toBe(false);
		expect(offersScreenBorderSetup({ kind: 'gamepad', action: 'back' }, false)).toBe(false);
		expect(offersScreenBorderSetup({ kind: 'keys', action: 'menu' }, false)).toBe(false);
		expect(offersScreenBorderSetup({ kind: 'keys' }, false)).toBe(false);
	});
});
