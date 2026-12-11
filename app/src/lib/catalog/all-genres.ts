/**
 * The genres of the All page, which lists movies and series together. TMDB keeps one genre list
 * for movies and one for series: most genres are in both under the same id (Drama, Comedy,
 * Animation…), but series pair some movie genres (Action & Adventure, Sci-Fi & Fantasy, War &
 * Politics), and each list has genres the other lacks (Horror for movies, Reality for series).
 * The All page offers every movie genre and the series genres no movie genre stands for, so each
 * genre shows once, under its plainest name. A genre then filters each list by its own id where
 * that list has it, by its series pair where it has one (Action: Action & Adventure series), and
 * leaves out the list that has neither (Horror: movies only), since none of its titles is of it.
 * @module
 */

import * as v from 'valibot';
import type { Genre } from './genres.ts';
import { genreIdSchema, type GenreId } from './ids.ts';

function genreId(id: number): GenreId {
	return v.parse(genreIdSchema, id);
}

/** Movie genres, by id, and the series genre that pairs each with another. */
const SERIES_PAIRS: ReadonlyMap<number, GenreId> = new Map([
	// Action, Adventure: Action & Adventure.
	[28, genreId(10759)],
	[12, genreId(10759)],
	// Science Fiction, Fantasy: Sci-Fi & Fantasy.
	[878, genreId(10765)],
	[14, genreId(10765)],
	// War: War & Politics.
	[10752, genreId(10768)]
]);

const PAIRED: ReadonlySet<number> = new Set(SERIES_PAIRS.values());

const byName = new Intl.Collator('en');

/** The All page's genres, from the movies' and the series' lists, by name. */
export function allGenres(movieGenres: readonly Genre[], seriesGenres: readonly Genre[]): Genre[] {
	const movieIds = new Set<number>(movieGenres.map((genre) => genre.id));
	const seriesOnly = seriesGenres.filter(
		(genre) => !movieIds.has(genre.id) && !PAIRED.has(genre.id)
	);
	return [...movieGenres, ...seriesOnly].sort((first, second) =>
		byName.compare(first.name, second.name)
	);
}

/**
 * The genre of `genres` (one kind's list) that `genre`, chosen on the All page, filters that
 * kind's titles by: itself, or its series pair; `undefined` when the list has neither.
 */
export function matchingGenre(genre: GenreId, genres: readonly Genre[]): GenreId | undefined {
	const has = (id: GenreId): boolean => genres.some((entry) => entry.id === id);
	if (has(genre)) return genre;
	const pair = SERIES_PAIRS.get(genre);
	return pair !== undefined && has(pair) ? pair : undefined;
}
