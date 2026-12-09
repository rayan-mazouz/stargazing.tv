/**
 * Tests of when the player's controls show, with fake timers.
 * @module
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ControlsVisibility } from './controls-visibility.svelte.ts';

describe('ControlsVisibility', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('hides 3 s after the last input, unless something keeps them', () => {
		let kept = false;
		const controls = new ControlsVisibility(() => kept);
		expect(controls.visible).toBe(true);
		vi.advanceTimersByTime(2000);
		controls.show();
		vi.advanceTimersByTime(2999);
		expect(controls.visible).toBe(true);
		vi.advanceTimersByTime(1);
		expect(controls.visible).toBe(false);
		kept = true;
		expect(controls.visible).toBe(true);
		controls.dispose();
	});

	it('toggles on a tap', () => {
		const controls = new ControlsVisibility(() => false);
		controls.toggle();
		expect(controls.visible).toBe(false);
		controls.toggle();
		expect(controls.visible).toBe(true);
		controls.dispose();
	});
});
