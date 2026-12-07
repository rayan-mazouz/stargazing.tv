/**
 * Durations and positions in seconds, the unit of every time in the player, the streams module
 * and the library (AGENTS.md, Formats). A branded type, created only by {@link seconds} or
 * {@link finiteSeconds}, so a count of milliseconds or a frame number can never pass for one.
 * @module
 */

import * as v from 'valibot';

/** Validates a time in seconds: any finite number (an offset may be negative). */
export const secondsSchema = v.pipe(v.number(), v.finite(), v.brand('Seconds'));

/** A duration or a position, in seconds. */
export type Seconds = v.InferOutput<typeof secondsSchema>;

/**
 * `value` as {@link Seconds}, for a time computed from other valid times.
 *
 * @throws RangeError when `value` isn't finite: a bug in the computation that produced it.
 */
export function seconds(value: number): Seconds {
	const result = v.safeParse(secondsSchema, value);
	if (!result.success)
		throw new RangeError(`expected a finite number of seconds, got ${String(value)}`);
	return result.output;
}

/**
 * `value` as {@link Seconds}, or `undefined` when it isn't finite: for times read from outside,
 * such as a media element's `duration` (`NaN` before its metadata, `Infinity` for a live stream).
 */
export function finiteSeconds(value: number): Seconds | undefined {
	const result = v.safeParse(secondsSchema, value);
	return result.success ? result.output : undefined;
}
