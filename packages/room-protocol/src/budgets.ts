/**
 * Budgets of the room socket: token buckets that allow a burst and a steady rate after it. The
 * room enforces them (spending one closes the socket with `tooManyMessages`), and the app keeps
 * the same request budget on its side, holding requests back rather than spending it, so both
 * read one figure.
 * @module
 */

/** A budget's size: how much may be spent at once, and how fast it fills again after. */
export interface BudgetRate {
	readonly burst: number;
	/** The time it takes to win one back, in milliseconds. */
	readonly refillMs: number;
}

/**
 * The requests of a socket, each a stored state when it changes something. The app holds its
 * requests back rather than spend more (a run of seeks merged into its latest), so 20 at once
 * cover several seconds of taps on seek forward or of play and pause pressed again and again,
 * before the app paces them.
 */
export const REQUEST_RATE: BudgetRate = { burst: 20, refillMs: 2000 };

/** What a budget has left, as of `updatedAt` (milliseconds). */
export interface Budget {
	readonly tokens: number;
	readonly updatedAt: number;
}

/** A budget of `rate` nothing was spent from yet, at `now`. */
export function fullBudget(rate: BudgetRate, now: number): Budget {
	return { tokens: rate.burst, updatedAt: now };
}

/** Spends one from `budget` at `now`: the budget after it, or `undefined` when none is left. */
export function spend(rate: BudgetRate, budget: Budget, now: number): Budget | undefined {
	const refill = Math.max(0, now - budget.updatedAt) / rate.refillMs;
	const refilled = Math.min(rate.burst, budget.tokens + refill);
	if (refilled < 1) return undefined;
	return { tokens: refilled - 1, updatedAt: Math.max(now, budget.updatedAt) };
}

/** The first time, in milliseconds, one can be spent from `budget`. */
export function spendableAt(rate: BudgetRate, budget: Budget): number {
	return budget.updatedAt + Math.ceil(Math.max(0, 1 - budget.tokens) * rate.refillMs);
}
