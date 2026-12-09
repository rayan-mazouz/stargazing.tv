/**
 * The room's budgets (AGENTS.md, Limits; docs/architecture/backend.md, Limits): token buckets that
 * allow a burst and a steady rate after it, so a socket or a room can never spend the day's free
 * allowances with valid traffic alone. Each socket has one for every message (each costs the
 * Durable Object a request, at the WebSocket rate) and one for its requests; the room has one for
 * its changes (each stored state is a row written), shared by everyone in it. The keep-alive never
 * reaches them (the auto-response answers it). Every budget survives hibernation: a socket's in
 * its attachment, the room's with its stored state.
 * @module
 */

/** A budget's size: how much may be spent at once, and how fast it fills again after. */
export interface BudgetRate {
	readonly burst: number;
	/** The time it takes to win one back, in milliseconds. */
	readonly refillMs: number;
}

/**
 * Every message of a socket. The burst covers a join (the join, its clock samples, a status, the
 * first requests); the app's steady traffic stays under 1 a second (a status at most every 2 s,
 * requests under their own budget, a clock sample every 3 minutes).
 */
export const MESSAGE_RATE: BudgetRate = { burst: 30, refillMs: 1000 };

/**
 * The requests of a socket, each a stored state when it changes something. The app sends a quick
 * run of seeks as one request; 20 at once still covers taps on seek forward a third of a second
 * apart, or play and pause pressed again and again, for several seconds.
 */
export const REQUEST_RATE: BudgetRate = { burst: 20, refillMs: 2000 };

/**
 * The changes of a room, everyone's together: a busy room of 8 makes a few dozen an hour, and 100
 * at once covers everyone picking a movie, its episode and a provider and seeking around it.
 * Spent in full, a room writes about 8,700 states a day.
 */
export const ROOM_CHANGE_RATE: BudgetRate = { burst: 100, refillMs: 10_000 };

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
