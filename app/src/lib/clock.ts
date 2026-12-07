/**
 * The app's one source of the current time. Code that depends on "now" (which titles have aired,
 * cache expiry, when progress changed) takes a {@link Clock} instead of calling `Date.now()`, so
 * tests can fix the time without faking the whole environment.
 * @module
 */

/** A source of the current time. */
export interface Clock {
	/** The current time, in milliseconds since the Unix epoch. */
	readonly now: () => number;
}

/** The system's clock. */
export const systemClock: Clock = { now: () => Date.now() };

/**
 * A clock stopped at `time` (milliseconds since the Unix epoch, or an ISO 8601 string), for tests.
 *
 * @example
 * const clock = fixedClock('2026-12-07T12:00:00Z');
 * clock.now() === Date.UTC(2026, 11, 7, 12); // true
 */
export function fixedClock(time: number | string): Clock {
	const milliseconds = typeof time === 'number' ? time : Date.parse(time);
	return { now: () => milliseconds };
}
