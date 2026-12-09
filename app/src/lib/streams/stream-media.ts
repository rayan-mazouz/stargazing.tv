/**
 * What the player plays: a movie, or one episode of a series, by its TMDB ids, as the streams
 * module asks telescope for it.
 * @module
 */

import type { Media } from '@stargazing/telescope';
import * as v from 'valibot';
import {
	episodeNumberSchema,
	seasonNumberSchema,
	tmdbIdSchema,
	type EpisodeNumber,
	type SeasonNumber,
	type TmdbId
} from '#lib/catalog/ids.ts';

/** A movie, or an episode of a series (season 0 holds the specials). */
export type StreamMedia =
	| { readonly kind: 'movie'; readonly id: TmdbId }
	| {
			readonly kind: 'episode';
			readonly seriesId: TmdbId;
			readonly season: SeasonNumber;
			readonly episode: EpisodeNumber;
	  };

/** Validates a stored movie or episode (the library's records, downloads). */
export const streamMediaSchema = v.variant('kind', [
	v.object({ kind: v.literal('movie'), id: tmdbIdSchema }),
	v.object({
		kind: v.literal('episode'),
		seriesId: tmdbIdSchema,
		season: seasonNumberSchema,
		episode: episodeNumberSchema
	})
]);

/** `media` as telescope takes it. Its ids are validated already, so telescope never throws. */
export function telescopeMedia(media: StreamMedia): Media {
	return media.kind === 'movie'
		? { kind: 'movie', tmdbId: media.id }
		: { kind: 'episode', tmdbId: media.seriesId, season: media.season, episode: media.episode };
}
