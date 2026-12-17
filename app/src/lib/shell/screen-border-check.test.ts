/**
 * Tests of the first start's screen-border check: which first inputs show the setup.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { offersScreenBorderSetup } from './screen-border-check.ts';

describe('offersScreenBorderSetup', () => {
	it("shows the setup for a controller's direction or select", () => {
		expect(offersScreenBorderSetup({ kind: 'gamepad', action: 'down' })).toBe(true);
		expect(offersScreenBorderSetup({ kind: 'gamepad', action: 'select' })).toBe(true);
	});

	it("shows it for a remote's or a keyboard's direction or select", () => {
		expect(offersScreenBorderSetup({ kind: 'keys', action: 'right' })).toBe(true);
		expect(offersScreenBorderSetup({ kind: 'keys', action: 'select' })).toBe(true);
	});

	it('leaves out the pointer, other actions and keys without one', () => {
		expect(offersScreenBorderSetup({ kind: 'pointer' })).toBe(false);
		expect(offersScreenBorderSetup({ kind: 'gamepad', action: 'back' })).toBe(false);
		expect(offersScreenBorderSetup({ kind: 'keys', action: 'menu' })).toBe(false);
		expect(offersScreenBorderSetup({ kind: 'keys' })).toBe(false);
	});
});
