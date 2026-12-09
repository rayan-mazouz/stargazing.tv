/**
 * Tests of the room's budgets: the burst, then the steady rate, for each socket's messages and
 * requests and for the room's changes.
 * @module
 */

import { describe, expect, it } from 'vitest';
import {
	fullBudget,
	MESSAGE_RATE,
	REQUEST_RATE,
	ROOM_CHANGE_RATE,
	spend,
	type Budget,
	type BudgetRate
} from './budgets.ts';

/** Spends `count` from `budget` at `now`: the budget left, or `undefined` once out. */
function spendMany(
	rate: BudgetRate,
	budget: Budget | undefined,
	count: number,
	now: number
): Budget | undefined {
	let left = budget;
	for (let index = 0; index < count && left !== undefined; index++) left = spend(rate, left, now);
	return left;
}

describe('spend', () => {
	it.each([
		['messages', MESSAGE_RATE, 30],
		['requests', REQUEST_RATE, 20],
		['room changes', ROOM_CHANGE_RATE, 100]
	])('allows a burst of %s at once, and no more', (_case, rate, burst) => {
		const spent = spendMany(rate, fullBudget(rate, 0), burst, 0);
		expect(spent).toEqual({ tokens: 0, updatedAt: 0 });
		expect(spend(rate, { tokens: 0, updatedAt: 0 }, 0)).toBeUndefined();
	});

	it('refills messages at 1 a second, up to the burst', () => {
		const spent = { tokens: 0, updatedAt: 0 };
		expect(spend(MESSAGE_RATE, spent, 999)).toBeUndefined();
		expect(spendMany(MESSAGE_RATE, spent, 3, 3000)).toEqual({ tokens: 0, updatedAt: 3000 });
		expect(spendMany(MESSAGE_RATE, spent, 4, 3000)).toBeUndefined();
		expect(spend(MESSAGE_RATE, spent, 3_600_000)).toEqual({ tokens: 29, updatedAt: 3_600_000 });
	});

	it('refills requests at 1 every 2 seconds', () => {
		const spent = { tokens: 0, updatedAt: 0 };
		expect(spend(REQUEST_RATE, spent, 1999)).toBeUndefined();
		expect(spend(REQUEST_RATE, spent, 2000)).toEqual({ tokens: 0, updatedAt: 2000 });
	});

	it("refills the room's changes at 1 every 10 seconds", () => {
		const spent = { tokens: 0, updatedAt: 0 };
		expect(spend(ROOM_CHANGE_RATE, spent, 9999)).toBeUndefined();
		expect(spendMany(ROOM_CHANGE_RATE, spent, 6, 60_000)).toEqual({
			tokens: 0,
			updatedAt: 60_000
		});
	});

	it('never refills from a clock that went back', () => {
		expect(spend(REQUEST_RATE, { tokens: 1, updatedAt: 5000 }, 1000)).toEqual({
			tokens: 0,
			updatedAt: 5000
		});
	});
});
