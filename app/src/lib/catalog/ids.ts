/**
 * The identifiers of the catalog: TMDB ids, the kind of a title, season and episode numbers,
 * genre ids. Each is a branded type, created only by its schema, so a raw `number` can never be
 * passed where an id is expected. TMDB ids are the ids telescope, TheIntroDB and the library use.
 * @module
 */

import * as v from 'valibot';

/** Validates a TMDB id: a positive safe integer. */
export const tmdbIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.brand('TmdbId'));

/** A TMDB id of a movie, series, person, collection or season. Unique within its kind only. */
export type TmdbId = v.InferOutput<typeof tmdbIdSchema>;

/** Validates a season number: a non-negative safe integer (season 0 holds the specials). */
export const seasonNumberSchema = v.pipe(
	v.number(),
	v.safeInteger(),
	v.minValue(0),
	v.brand('SeasonNumber')
);

/** A season's number within its series; 0 is TMDB's season of specials. */
export type SeasonNumber = v.InferOutput<typeof seasonNumberSchema>;

/** Validates an episode number: a non-negative safe integer. */
export const episodeNumberSchema = v.pipe(
	v.number(),
	v.safeInteger(),
	v.minValue(0),
	v.brand('EpisodeNumber')
);

/** An episode's number within its season. */
export type EpisodeNumber = v.InferOutput<typeof episodeNumberSchema>;

/** Validates a genre id: a positive safe integer. */
export const genreIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.brand('GenreId'));

/** A TMDB genre id. Movies and series have separate genre lists, sharing some ids. */
export type GenreId = v.InferOutput<typeof genreIdSchema>;

/** The kinds of title: a movie, or a series (`tv`, TMDB's own name, used in its paths). */
export type TitleKind = 'movie' | 'tv';

/** What identifies a title: its kind and its TMDB id. */
export interface TitleKey {
	readonly kind: TitleKind;
	readonly id: TmdbId;
}
