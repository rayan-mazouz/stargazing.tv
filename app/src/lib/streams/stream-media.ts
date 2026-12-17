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

/** Whether two medias are of the same title: the same movie, or episodes of the same series. */
export function sameTitle(first: StreamMedia, second: StreamMedia): boolean {
	if (first.kind === 'movie') return second.kind === 'movie' && first.id === second.id;
	return second.kind === 'episode' && first.seriesId === second.seriesId;
}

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

/**
 * What TMDB says of a movie's or series' title besides its id, for the providers that find titles
 * by name (Rigel, Capella): its names, the year it came out, and its countries.
 */
export interface TitleNames {
	readonly name: string;
	/** Its name in its original language, when TMDB gives one apart. */
	readonly originalName: string | undefined;
	/** The year of the movie's release, or of the series' first episode, when known. */
	readonly year: number | undefined;
	/** ISO 3166-1 codes; empty when unknown. */
	readonly countries: readonly string[];
}

/** Longest name a title has on TMDB, with room to spare (telescope refuses longer). */
const MAX_NAME_LENGTH = 500;

/** Validates stored title names (downloads), as telescope takes them. */
export const titleNamesSchema = v.object({
	name: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(MAX_NAME_LENGTH)),
	originalName: v.union([
		v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(MAX_NAME_LENGTH)),
		v.undefined()
	]),
	year: v.union([
		v.pipe(v.number(), v.integer(), v.minValue(1870), v.maxValue(2200)),
		v.undefined()
	]),
	countries: v.pipe(v.array(v.pipe(v.string(), v.regex(/^[A-Z]{2}$/))), v.readonly())
});

/**
 * A title's names as the lookup takes them, from what its page shows: its name and original name,
 * the date it came out (`YYYY-MM-DD`) and its countries. A name telescope wouldn't take (empty,
 * or too long) leaves the names out: Rigel and Capella aren't asked then.
 */
export function titleNames(title: {
	readonly name: string;
	readonly originalName?: string | undefined;
	readonly date?: string | undefined;
	readonly countries: readonly string[];
}): TitleNames | undefined {
	const year = title.date === undefined ? undefined : Number(title.date.slice(0, 4));
	const names = v.safeParse(titleNamesSchema, {
		name: title.name,
		originalName: title.originalName,
		year,
		countries: title.countries
	});
	return names.success ? names.output : undefined;
}

/** `media` as telescope takes it. Its ids are validated already, so telescope never throws. */
export function telescopeMedia(media: StreamMedia): Media {
	return media.kind === 'movie'
		? { kind: 'movie', tmdbId: media.id }
		: { kind: 'episode', tmdbId: media.seriesId, season: media.season, episode: media.episode };
}
