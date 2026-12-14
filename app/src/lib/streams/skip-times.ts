/**
 * The parts of a movie or episode the player offers to skip (intro, recap, outro), from
 * TheIntroDB through telescope. Fetched alongside the stream lookup (`fetch-skip-times.ts`); a
 * failure leaves the player without skip times, never without playback.
 * @module
 */

import type { SkipTimes, TimeRange } from '@stargazing/telescope';
import { seconds, type Seconds } from '#lib/seconds.ts';

/** A part of the video, in seconds from its start. */
export interface SkipRange {
	readonly start: Seconds;
	/** `undefined` when it runs to the end of the video. */
	readonly end: Seconds | undefined;
}

/** The parts of a video the player can skip; each list is empty when nothing is known. */
export interface SkipSegments {
	readonly intro: readonly SkipRange[];
	/** The "previously on…" part. */
	readonly recap: readonly SkipRange[];
	/** The end credits. */
	readonly outro: readonly SkipRange[];
}

/** No skip times: what the player uses when they are unknown or failed to load. */
export const NO_SKIP_SEGMENTS: SkipSegments = { intro: [], recap: [], outro: [] };

/** `ranges` in time order, as skip ranges. */
function skipRanges(ranges: readonly TimeRange[]): readonly SkipRange[] {
	return ranges
		.map(({ start, end }) => ({
			start: seconds(start),
			end: end === undefined ? undefined : seconds(end)
		}))
		.toSorted((first, second) => first.start - second.start);
}

/** Whether `segments` know any part of the video. */
export function hasSkipSegments(segments: SkipSegments): boolean {
	return segments.intro.length + segments.recap.length + segments.outro.length > 0;
}

/**
 * The segments the player skips while `stream` plays: TheIntroDB's (`introDb`), unless it knows
 * none, then those of the stream's provider, timed to its cut (Vega's), if any.
 */
export function playingSkipSegments(
	introDb: SkipSegments,
	stream: { readonly skipSegments: SkipSegments | undefined } | undefined
): SkipSegments {
	if (hasSkipSegments(introDb)) return introDb;
	return stream?.skipSegments ?? NO_SKIP_SEGMENTS;
}

/** telescope's skip times as the player's segments (the preview after the credits isn't used). */
export function skipSegmentsOf(times: SkipTimes): SkipSegments {
	return {
		intro: skipRanges(times.intro),
		recap: skipRanges(times.recap),
		outro: skipRanges(times.outro)
	};
}
