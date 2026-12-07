/**
 * Which of a title's videos the Trailer button plays: the first of TMDB's videos that is on
 * YouTube, of type `Trailer` and in English, official ones before the others (AGENTS.md,
 * Trailers). The YouTube id is validated against YouTube's pattern before it can reach the
 * embed's URL.
 * @module
 */

import * as v from 'valibot';
import { flagField, listOf, optionalTextField } from './tmdb-fields.ts';

/** Validates a YouTube video id: 11 characters of YouTube's URL-safe alphabet. */
export const youTubeVideoIdSchema = v.pipe(
	v.string(),
	v.regex(/^[A-Za-z0-9_-]{11}$/),
	v.brand('YouTubeVideoId')
);

/** A validated YouTube video id. */
export type YouTubeVideoId = v.InferOutput<typeof youTubeVideoIdSchema>;

/** A title's trailer, on YouTube. */
export interface Trailer {
	readonly youTubeId: YouTubeVideoId;
	/** The video's name on TMDB ("Official Trailer"), when it has one. */
	readonly name?: string | undefined;
}

const videoSchema = v.object({
	site: v.string(),
	type: v.string(),
	key: v.string(),
	iso_639_1: optionalTextField,
	official: flagField,
	name: optionalTextField
});

/** Validates the `videos` TMDB appends to a title. */
export const videosSchema = v.object({ results: listOf(videoSchema) });

/** A title's videos, as TMDB lists them, validated. */
export type Videos = v.InferOutput<typeof videosSchema>;

/** The trailer the title page plays, or `undefined` when no video qualifies. */
export function chooseTrailer(videos: Videos | undefined): Trailer | undefined {
	const trailers = (videos?.results ?? []).flatMap((video) => {
		if (video.site !== 'YouTube' || video.type !== 'Trailer' || video.iso_639_1 !== 'en') return [];
		const youTubeId = v.safeParse(youTubeVideoIdSchema, video.key);
		return youTubeId.success
			? [{ trailer: { youTubeId: youTubeId.output, name: video.name }, official: video.official }]
			: [];
	});
	return (trailers.find((candidate) => candidate.official) ?? trailers[0])?.trailer;
}
