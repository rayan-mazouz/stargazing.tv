/**
 * Tests of drift correction: nothing under 0.3 s, a nudge up to 2 s that lasts until within
 * 0.15 s, a seek beyond, at the room's speed, speeds other than 1 included.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { correctDrift } from './drift.ts';

describe('correctDrift', () => {
	it('leaves a drift under 0.3 s alone', () => {
		expect(correctDrift(100.29, 100, 1, false)).toEqual({ kind: 'rate', rate: 1 });
		expect(correctDrift(99.71, 100, 1, false)).toEqual({ kind: 'rate', rate: 1 });
	});

	it('slows down when ahead and speeds up when behind, by 5 %', () => {
		// Exactly 0.3 s ahead (from 0, so no rounding in the subtraction).
		expect(correctDrift(0.3, 0, 1, false)).toEqual({ kind: 'rate', rate: 0.95 });
		expect(correctDrift(98.5, 100, 1, false)).toEqual({ kind: 'rate', rate: 1.05 });
	});

	it("nudges around the room's speed", () => {
		expect(correctDrift(101, 100, 2, false)).toEqual({ kind: 'rate', rate: 1.9 });
		expect(correctDrift(99, 100, 0.5, false)).toEqual({ kind: 'rate', rate: 0.525 });
		expect(correctDrift(100.1, 100, 1.5, false)).toEqual({ kind: 'rate', rate: 1.5 });
	});

	it("keeps nudging until within 0.15 s, then plays at the room's speed", () => {
		expect(correctDrift(100.2, 100, 1, true)).toEqual({ kind: 'rate', rate: 0.95 });
		expect(correctDrift(0.15, 0, 1, true)).toEqual({ kind: 'rate', rate: 1 });
		expect(correctDrift(99.8, 100, 1.25, true)).toEqual({ kind: 'rate', rate: 1.3125 });
	});

	it('seeks to where the room is beyond 2 s', () => {
		expect(correctDrift(102, 100, 1, false)).toEqual({ kind: 'rate', rate: 0.95 });
		expect(correctDrift(102.01, 100, 1, false)).toEqual({ kind: 'seek', position: 100 });
		expect(correctDrift(50, 100, 0.25, true)).toEqual({ kind: 'seek', position: 100 });
	});
});
