/**
 * The room's budgets (AGENTS.md, Limits; docs/architecture/backend.md, Limits): token buckets that
 * allow a burst and a steady rate after it, so a socket or a room can never spend the day's free
 * allowances with valid traffic alone. Each socket has one for every message (each costs the
 * Durable Object a request, at the WebSocket rate) and one for its requests; the room has one for
 * its changes (each stored state is a row written), shared by everyone in it. The keep-alive never
 * reaches them (the auto-response answers it). Every budget survives hibernation: a socket's in
 * its attachment, the room's with its stored state. The token buckets, and the request budget the
 * app keeps too, are the room protocol's (`packages/room-protocol/src/budgets.ts`).
 * @module
 */

import type { BudgetRate } from '@stargazing/room-protocol';

/**
 * Every message of a socket. The burst covers a join (the join, its clock samples, a status, the
 * first requests); the app's steady traffic stays under 1 a second (a status at most every 2 s,
 * requests under their own budget, a clock sample every 3 minutes).
 */
export const MESSAGE_RATE: BudgetRate = { burst: 30, refillMs: 1000 };

/**
 * The changes of a room, everyone's together: a busy room of 8 makes a few dozen an hour, and 100
 * at once covers everyone picking a movie, its episode and a provider and seeking around it.
 * Spent in full, a room writes about 8,700 states a day.
 */
export const ROOM_CHANGE_RATE: BudgetRate = { burst: 100, refillMs: 10_000 };
