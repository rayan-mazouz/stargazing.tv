/**
 * Fetches the subtitle service's list of files for a movie or episode, through telescope. Apart
 * from the list's types (`subtitle-sources.ts`), so that only the player's on-demand code loads
 * telescope.
 * @module
 */

import { getSubtitles } from '@stargazing/telescope';
import { failure, success, type Result } from '#lib/result.ts';
import { telescopeMedia, type StreamMedia } from './stream-media.ts';
import { streamsErrorOf, type StreamsError } from './streams-error.ts';
import { listedSubtitlesOf, type ListedSubtitle } from './subtitle-sources.ts';

/** Fetches the subtitle service's list for `media`. */
export async function fetchListedSubtitles(
	media: StreamMedia,
	signal: AbortSignal
): Promise<Result<readonly ListedSubtitle[], StreamsError>> {
	const subtitles = await getSubtitles(telescopeMedia(media), { signal });
	return subtitles.ok
		? success(listedSubtitlesOf(subtitles.value))
		: failure(streamsErrorOf(subtitles.error));
}
