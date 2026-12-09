/**
 * Moments the library records (when progress changed, when a title joined the watchlist), as ISO
 * 8601 strings in UTC (AGENTS.md, Formats), in the one form `Date.prototype.toISOString` writes
 * (`2026-12-07T12:00:00.000Z`). That form has a fixed width, so two timestamps compare as strings.
 * @module
 */

import * as v from 'valibot';
import type { Clock } from '#lib/clock.ts';

/** Validates a timestamp: an ISO 8601 string in UTC, exactly as `toISOString` writes it. */
export const timestampSchema = v.pipe(
	v.string(),
	v.check((text) => {
		const time = Date.parse(text);
		return Number.isFinite(time) && new Date(time).toISOString() === text;
	}),
	v.brand('Timestamp')
);

/** A moment, as an ISO 8601 string in UTC. */
export type Timestamp = v.InferOutput<typeof timestampSchema>;

/** The current moment of `clock`. */
export function now(clock: Clock): Timestamp {
	return v.parse(timestampSchema, new Date(clock.now()).toISOString());
}

/** Orders two timestamps: negative when `first` is earlier, positive when later, 0 when equal. */
export function compareTimestamps(first: Timestamp, second: Timestamp): number {
	if (first === second) return 0;
	return first < second ? -1 : 1;
}
