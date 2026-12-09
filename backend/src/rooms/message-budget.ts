/**
 * Each socket's message budget (AGENTS.md, Limits): a token bucket that allows a burst (the clock
 * samples of a join, a few quick requests) and a steady rate after it. A socket that runs out is
 * closed. The keep-alive never reaches it (the auto-response answers it).
 * @module
 */

/** How many messages a socket may send at once. */
export const MESSAGE_BURST = 30;

/** How many messages a socket may send each second, once its burst is spent. */
export const MESSAGES_PER_SECOND = 3;

/** A socket's budget: the messages it may still send, as of `updatedAt` (milliseconds). */
export interface MessageBudget {
	readonly tokens: number;
	readonly updatedAt: number;
}

/** The budget of a socket that sent nothing yet. */
export function fullBudget(now: number): MessageBudget {
	return { tokens: MESSAGE_BURST, updatedAt: now };
}

/** Spends one message at `now`: the budget after it, or `undefined` when none is left. */
export function spendMessage(budget: MessageBudget, now: number): MessageBudget | undefined {
	const refilled = Math.min(
		MESSAGE_BURST,
		budget.tokens + (Math.max(0, now - budget.updatedAt) / 1000) * MESSAGES_PER_SECOND
	);
	if (refilled < 1) return undefined;
	return { tokens: refilled - 1, updatedAt: now };
}
