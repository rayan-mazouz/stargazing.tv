/**
 * Fetches the skip times of a movie or episode from TheIntroDB, through telescope. Apart from
 * their types (`skip-times.ts`), so that only the player's on-demand code loads telescope.
 * @module
 */

import { getSkipTimes } from '@stargazing/telescope';
import { failure, success, type Result } from '#lib/result.ts';
import { skipSegmentsOf, type SkipSegments } from './skip-times.ts';
import { telescopeMedia, type StreamMedia } from './stream-media.ts';
import { streamsErrorOf, type StreamsError } from './streams-error.ts';

/** Fetches the skip times of `media`; empty lists when nobody submitted any. */
export async function fetchSkipSegments(
	media: StreamMedia,
	signal: AbortSignal
): Promise<Result<SkipSegments, StreamsError>> {
	const times = await getSkipTimes(telescopeMedia(media), { signal });
	return times.ok ? success(skipSegmentsOf(times.value)) : failure(streamsErrorOf(times.error));
}
