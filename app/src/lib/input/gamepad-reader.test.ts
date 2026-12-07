/**
 * Tests of the controller reader: the standard mapping, one action per press, the stick's dead
 * zone, and held directions repeating after a delay, then faster, down to the shortest interval.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { GamepadReader, type GamepadState } from './gamepad-reader.ts';

const RELEASED: GamepadState = { buttons: [], axes: [0, 0] };

/** A state with the buttons at `indices` pressed. */
function pressing(...indices: number[]): GamepadState {
	const buttons: boolean[] = Array.from({ length: 17 }, () => false);
	for (const index of indices) buttons[index] = true;
	return { buttons, axes: [0, 0] };
}

function leaning(x: number, y: number): GamepadState {
	return { buttons: [], axes: [x, y] };
}

describe('GamepadReader', () => {
	it('maps the standard buttons', () => {
		const expected = [
			[0, 'select'],
			[1, 'back'],
			[2, 'playPause'],
			[3, 'menu'],
			[4, 'seekBackward'],
			[5, 'seekForward'],
			[8, 'back'],
			[9, 'menu'],
			[12, 'up'],
			[13, 'down'],
			[14, 'left'],
			[15, 'right']
		] as const;
		for (const [index, action] of expected) {
			const reader = new GamepadReader();
			expect(reader.read(pressing(index), 0)).toEqual([action]);
		}
		expect(new GamepadReader().read(pressing(6, 7, 10, 11, 16), 0)).toEqual([]);
	});

	it('gives one action per press', () => {
		const reader = new GamepadReader();
		expect(reader.read(pressing(0), 0)).toEqual(['select']);
		expect(reader.read(pressing(0), 16)).toEqual([]);
		expect(reader.read(pressing(0), 2000)).toEqual([]);
		expect(reader.read(RELEASED, 2016)).toEqual([]);
		expect(reader.read(pressing(0), 2032)).toEqual(['select']);
	});

	it('repeats a held direction after a delay, then faster', () => {
		const reader = new GamepadReader();
		expect(reader.read(pressing(13), 0)).toEqual(['down']);
		expect(reader.read(pressing(13), 399)).toEqual([]);
		expect(reader.read(pressing(13), 400)).toEqual(['down']);
		// 160 ms later, then 136 ms (160 × 0.85), then 115.6 ms (136 × 0.85).
		expect(reader.read(pressing(13), 559)).toEqual([]);
		expect(reader.read(pressing(13), 560)).toEqual(['down']);
		expect(reader.read(pressing(13), 695)).toEqual([]);
		expect(reader.read(pressing(13), 696)).toEqual(['down']);
		expect(reader.read(pressing(13), 811)).toEqual([]);
		expect(reader.read(pressing(13), 811.6)).toEqual(['down']);
	});

	it('repeats no faster than every 50 ms', () => {
		const reader = new GamepadReader();
		const times: number[] = [];
		for (let now = 0; now <= 3000; now += 1) {
			if (reader.read(pressing(15), now).includes('right')) times.push(now);
		}
		const gaps = times.slice(1).map((time, index) => time - (times[index] ?? 0));
		expect(Math.min(...gaps)).toBe(50);
		expect(gaps.slice(-5)).toEqual([50, 50, 50, 50, 50]);
	});

	it('repeats seeks but not other buttons', () => {
		const reader = new GamepadReader();
		expect(reader.read(pressing(5, 0), 0)).toEqual(['select', 'seekForward']);
		expect(reader.read(pressing(5, 0), 400)).toEqual(['seekForward']);
	});

	it('starts a new delay when a direction is pressed again', () => {
		const reader = new GamepadReader();
		reader.read(pressing(14), 0);
		reader.read(RELEASED, 100);
		expect(reader.read(pressing(14), 200)).toEqual(['left']);
		expect(reader.read(pressing(14), 500)).toEqual([]);
		expect(reader.read(pressing(14), 600)).toEqual(['left']);
	});

	it('reads the stick past its dead zone, along its main axis', () => {
		expect(new GamepadReader().read(leaning(0.2, -0.45), 0)).toEqual([]);
		expect(new GamepadReader().read(leaning(0.1, -0.6), 0)).toEqual(['up']);
		expect(new GamepadReader().read(leaning(0.6, 0.55), 0)).toEqual(['right']);
		expect(new GamepadReader().read(leaning(-0.7, 0.2), 0)).toEqual(['left']);
		expect(new GamepadReader().read(leaning(0, 0.9), 0)).toEqual(['down']);
	});

	it('lets go of the stick only once it comes back past the release threshold', () => {
		const reader = new GamepadReader();
		expect(reader.read(leaning(0, 0.6), 0)).toEqual(['down']);
		expect(reader.read(leaning(0, 0.4), 16)).toEqual([]);
		expect(reader.held).toEqual(new Set(['down']));
		expect(reader.read(leaning(0, 0.3), 32)).toEqual([]);
		expect(reader.held).toEqual(new Set());
		expect(reader.read(leaning(0, 0.45), 48)).toEqual([]);
		expect(reader.read(leaning(0, 0.5), 64)).toEqual(['down']);
	});

	it('counts the D-pad and the stick held the same way as one press', () => {
		const reader = new GamepadReader();
		expect(reader.read({ buttons: pressing(12).buttons, axes: [0, -0.8] }, 0)).toEqual(['up']);
		expect(reader.read(leaning(0, -0.8), 16)).toEqual([]);
		expect(reader.read(pressing(12), 32)).toEqual([]);
	});
});
