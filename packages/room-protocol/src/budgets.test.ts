/**
 * Tests of the socket budgets' token buckets: the burst, the steady rate after it, and when one
 * can be spent again.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { fullBudget, REQUEST_RATE, spend, spendableAt, type Budget } from './budgets.ts';

/** Spends `count` from `budget` at `now`: the budget left, or `undefined` once out. */
function spendMany(budget: Budget | undefined, count: number, now: number): Budget | undefined {
	let left = budget;
	for (let index = 0; index < count && left !== undefined; index++) {
		left = spend(REQUEST_RATE, left, now);
	}
	return left;
}

describe('spend', () => {
	it('allows a burst of 20 requests at once, and no more', () => {
		expect(spendMany(fullBudget(REQUEST_RATE, 0), 20, 0)).toEqual({ tokens: 0, updatedAt: 0 });
		expect(spend(REQUEST_RATE, { tokens: 0, updatedAt: 0 }, 0)).toBeUndefined();
	});

	it('refills requests at 1 every 2 seconds, up to the burst', () => {
		const spent = { tokens: 0, updatedAt: 0 };
		expect(spend(REQUEST_RATE, spent, 1999)).toBeUndefined();
		expect(spend(REQUEST_RATE, spent, 2000)).toEqual({ tokens: 0, updatedAt: 2000 });
		expect(spendMany(spent, 3, 6000)).toEqual({ tokens: 0, updatedAt: 6000 });
		expect(spendMany(spent, 4, 6000)).toBeUndefined();
		expect(spend(REQUEST_RATE, spent, 3_600_000)).toEqual({ tokens: 19, updatedAt: 3_600_000 });
	});

	it('never refills from a clock that went back', () => {
		expect(spend(REQUEST_RATE, { tokens: 1, updatedAt: 5000 }, 1000)).toEqual({
			tokens: 0,
			updatedAt: 5000
		});
	});
});

describe('spendableAt', () => {
	it('is now with one left, else once the missing part has refilled', () => {
		expect(spendableAt(REQUEST_RATE, { tokens: 3, updatedAt: 1000 })).toBe(1000);
		expect(spendableAt(REQUEST_RATE, { tokens: 1, updatedAt: 1000 })).toBe(1000);
		expect(spendableAt(REQUEST_RATE, { tokens: 0, updatedAt: 1000 })).toBe(3000);
		expect(spendableAt(REQUEST_RATE, { tokens: 0.25, updatedAt: 1000 })).toBe(2500);
	});
});
