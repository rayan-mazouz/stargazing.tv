/**
 * The home page's discover rows: trending movies and anime, by popularity (TMDB's measure of what
 * is watched now), and the rows by genre: which genres, of movies or series, and the discover
 * query of each. Anime and animation have their own row and page, so the genres here are
 * live-action ones.
 * @module
 */

import * as v from 'valibot';
import type { Genre } from '#lib/catalog/genres.ts';
import { genreIdSchema, type GenreId, type TitleKind } from '#lib/catalog/ids.ts';
import type { DiscoverQuery } from '#lib/catalog/title-lists.ts';

/** The trending movies: the most popular released ones. */
export const TRENDING_MOVIES: DiscoverQuery = { kind: 'movie', sort: 'popularity' };

/** The trending anime: the most popular anime series. */
export const TRENDING_ANIME: DiscoverQuery = { kind: 'tv', anime: true, sort: 'popularity' };

/** A row of popular titles of one genre. */
export interface GenreRow {
	readonly kind: TitleKind;
	readonly genre: Genre;
	readonly query: DiscoverQuery;
}

/** TMDB's ids of the genres the home page shows a row of, in order. */
const ROW_GENRES: readonly (readonly [TitleKind, number])[] = [
	['movie', 28], // Action
	['tv', 80], // Crime
	['movie', 35], // Comedy
	['movie', 878], // Science Fiction
	['tv', 18], // Drama
	['movie', 27], // Horror
	['tv', 9648] // Mystery
];

/**
 * The genre rows, named from the genre lists of movies and series; a genre missing from its
 * list is left out.
 */
export function genreRows(
	movieGenres: readonly Genre[],
	seriesGenres: readonly Genre[]
): readonly GenreRow[] {
	return ROW_GENRES.flatMap(([kind, id]) => {
		const genreId: GenreId = v.parse(genreIdSchema, id);
		const genre = (kind === 'movie' ? movieGenres : seriesGenres).find(
			(candidate) => candidate.id === genreId
		);
		return genre === undefined
			? []
			: [{ kind, genre, query: { kind, genre: genre.id, sort: 'popularity' } }];
	});
}
