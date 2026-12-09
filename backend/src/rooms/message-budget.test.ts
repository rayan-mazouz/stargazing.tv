/**
 * Tests of each socket's message budget: the burst, then the steady rate.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { fullBudget, MESSAGE_BURST, spendMessage, type MessageBudget } from './message-budget.ts';

/** Spends `count` messages at `now`, from `budget`: the budget left, or `undefined` once out. */
function spend(
	budget: MessageBudget | undefined,
	count: number,
	now: number
): MessageBudget | undefined {
	let left = budget;
	for (let index = 0; index < count && left !== undefined; index++) left = spendMessage(left, now);
	return left;
}

describe('spendMessage', () => {
	it('allows a burst of 30 at once, and no more', () => {
		const spent = spend(fullBudget(0), MESSAGE_BURST, 0);
		expect(spent).toEqual({ tokens: 0, updatedAt: 0 });
		expect(spend(spent, 1, 0)).toBeUndefined();
	});

	it('refills 3 messages a second, up to the burst', () => {
		const spent = spend(fullBudget(0), MESSAGE_BURST, 0);
		expect(spend(spent, 3, 1000)).toEqual({ tokens: 0, updatedAt: 1000 });
		expect(spend(spent, 4, 1000)).toBeUndefined();
		expect(spend(spent, 1, 3_600_000)).toEqual({ tokens: MESSAGE_BURST - 1, updatedAt: 3_600_000 });
	});
});
