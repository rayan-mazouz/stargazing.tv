/**
 * Tests of one action per press: a controller whose presses arrive both as keys and through the
 * Gamepad API, in either order, gives one action each time; separate presses all count.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { InputAction, InputSource } from './actions.ts';
import { PressDeduplication } from './press-deduplication.ts';

function press(action: InputAction, source: InputSource, time: number, repeat = false) {
	return { action, source, time, repeat };
}

describe('PressDeduplication', () => {
	it('drops the key copy of a controller press', () => {
		const presses = new PressDeduplication();
		expect(presses.accept(press('down', 'gamepad', 1000))).toBe(true);
		expect(presses.accept(press('down', 'keys', 1030))).toBe(false);
	});

	it('drops the controller copy of a key press', () => {
		const presses = new PressDeduplication();
		expect(presses.accept(press('select', 'keys', 1000))).toBe(true);
		expect(presses.accept(press('select', 'gamepad', 1016))).toBe(false);
	});

	it("drops the system's Back after the controller's B", () => {
		const presses = new PressDeduplication();
		expect(presses.accept(press('back', 'gamepad', 500))).toBe(true);
		expect(presses.accept(press('back', 'keys', 560))).toBe(false);
	});

	it('matches each press once: the next press counts again', () => {
		const presses = new PressDeduplication();
		expect(presses.accept(press('right', 'gamepad', 0))).toBe(true);
		expect(presses.accept(press('right', 'keys', 20))).toBe(false);
		expect(presses.accept(press('right', 'gamepad', 120))).toBe(true);
		expect(presses.accept(press('right', 'keys', 140))).toBe(false);
	});

	it('keeps presses further apart than the window', () => {
		const presses = new PressDeduplication();
		expect(presses.accept(press('up', 'gamepad', 0))).toBe(true);
		expect(presses.accept(press('up', 'keys', 151))).toBe(true);
	});

	it('keeps different actions and presses from one source', () => {
		const presses = new PressDeduplication();
		expect(presses.accept(press('up', 'keys', 0))).toBe(true);
		expect(presses.accept(press('up', 'keys', 40))).toBe(true);
		expect(presses.accept(press('left', 'gamepad', 50))).toBe(true);
		// Two key presses and their two copies through the controller: two presses.
		expect(presses.accept(press('up', 'gamepad', 60))).toBe(false);
		expect(presses.accept(press('up', 'gamepad', 70))).toBe(false);
		expect(presses.accept(press('up', 'gamepad', 80))).toBe(true);
	});

	it('drops key repeats while the controller holds the same action', () => {
		const presses = new PressDeduplication();
		presses.setGamepadHeld(new Set(['down']));
		expect(presses.accept(press('down', 'gamepad', 0))).toBe(true);
		expect(presses.accept(press('down', 'keys', 10))).toBe(false);
		expect(presses.accept(press('down', 'keys', 500, true))).toBe(false);
		expect(presses.accept(press('down', 'gamepad', 400))).toBe(true);
		presses.setGamepadHeld(new Set());
		expect(presses.accept(press('down', 'keys', 2000, true))).toBe(true);
	});

	it('keeps key repeats when no controller holds the action', () => {
		const presses = new PressDeduplication();
		expect(presses.accept(press('left', 'keys', 0))).toBe(true);
		expect(presses.accept(press('left', 'keys', 500, true))).toBe(true);
		expect(presses.accept(press('left', 'keys', 533, true))).toBe(true);
	});
});
