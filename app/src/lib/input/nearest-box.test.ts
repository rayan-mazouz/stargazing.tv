/**
 * Tests of the nearest box: the smallest gap first, then the closest centres.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { nearestItem, type Box } from './nearest-box.ts';

function box(left: number, top: number, width: number, height: number): Box {
	return { left, top, right: left + width, bottom: top + height };
}

const identity = (item: Box): Box => item;

describe('nearestItem', () => {
	it('finds nothing among no items', () => {
		expect(nearestItem(box(0, 0, 10, 10), [], identity)).toBeUndefined();
	});

	it('picks the box with the smallest gap', () => {
		// A removed card at x 100 to 200, between a card 20 px to its left and one 40 px to its right.
		const left = box(0, 0, 80, 150);
		const right = box(240, 0, 100, 150);
		const below = box(100, 180, 100, 150);
		expect(nearestItem(box(100, 0, 100, 150), [right, below, left], identity)).toBe(left);
	});

	it('measures the gap diagonally', () => {
		// 30 px right and 40 px down: a 50 px gap, beyond the 45 px one straight below.
		const diagonal = box(130, 140, 50, 50);
		const straight = box(0, 145, 100, 50);
		expect(nearestItem(box(0, 0, 100, 100), [diagonal, straight], identity)).toBe(straight);
	});

	it('picks the closest centre among boxes that overlap the target', () => {
		const wide = box(0, 0, 400, 100);
		const centred = box(40, 40, 20, 20);
		expect(nearestItem(box(0, 0, 100, 100), [wide, centred], identity)).toBe(centred);
	});

	it('keeps the first of equally near boxes', () => {
		const first = box(120, 0, 100, 100);
		const second = box(-120, 0, 100, 100);
		expect(nearestItem(box(0, 0, 100, 100), [first, second], identity)).toBe(first);
	});
});
