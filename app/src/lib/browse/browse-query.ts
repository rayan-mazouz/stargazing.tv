/**
 * The browse pages' filters and sort, kept in the page's URL (`/movies?genre=18&sort=rating`) so
 * going back, reloading or sharing a link keeps them: reading them from the URL (anything
 * invalid falls back to its default), writing them back, and turning them into the catalog's
 * discover query.
 * @module
 */

import * as v from 'valibot';
import { genreIdSchema, type GenreId } from '#lib/catalog/ids.ts';
import { isAnimeGenre, type AnimeGenre } from '#lib/catalog/anime-genres.ts';
import type { DiscoverKind, DiscoverQuery, DiscoverSort } from '#lib/catalog/title-lists.ts';

/** The browse pages: all titles (movies and series), movies, series, and anime (movies or series). */
export type BrowseCategory = 'all' | 'movies' | 'series' | 'anime';

const CATEGORIES: readonly BrowseCategory[] = ['all', 'movies', 'series', 'anime'];

/** Whether `text` names a browse page. */
export function isBrowseCategory(text: string): text is BrowseCategory {
	return CATEGORIES.some((category) => category === text);
}

/** The sorts the browse pages offer, in the order they are listed. */
export const BROWSE_SORTS: readonly DiscoverSort[] = ['popularity', 'rating', 'releaseDate'];

/** The minimum ratings the browse pages offer. */
export const MINIMUM_RATINGS: readonly number[] = [5, 6, 7, 8, 9];

/** The first year the year filter offers: TMDB's catalog is sparse before it. */
export const FIRST_YEAR = 1900;

/** A browse page's filters and sort. */
export interface BrowseFilters {
	/** Movies, series, or both on the All page; only the Anime page offers a choice of the three. */
	readonly kind: DiscoverKind;
	/** TMDB's genre, on every page but Anime's. */
	readonly genre?: GenreId | undefined;
	/** The anime genre, on the Anime page (see `anime-genres.ts`). */
	readonly animeGenre?: AnimeGenre | undefined;
	readonly year?: number | undefined;
	readonly minimumRating?: number | undefined;
	readonly sort: DiscoverSort;
}

/** The kind of titles a category lists by default. */
function defaultKind(category: BrowseCategory): DiscoverKind {
	switch (category) {
		case 'all':
			return 'all';
		case 'movies':
			return 'movie';
		case 'series':
		case 'anime':
			return 'tv';
		default: {
			const unknownCategory: never = category;
			return unknownCategory;
		}
	}
}

function integerOf(text: string | null): number | undefined {
	if (text === null || !/^\d{1,4}$/.test(text)) return undefined;
	return Number(text);
}

function sortOf(text: string | null): DiscoverSort {
	return BROWSE_SORTS.find((sort) => sort === text) ?? 'popularity';
}

/**
 * The filters `search` (a browse page's URL parameters) sets for `category` in `currentYear`.
 * A value that is invalid, or not offered, is left at its default.
 */
export function readBrowseFilters(
	category: BrowseCategory,
	search: URLSearchParams,
	currentYear: number
): BrowseFilters {
	const kindText = search.get('kind');
	const kind =
		category === 'anime' && (kindText === 'movie' || kindText === 'tv' || kindText === 'all')
			? kindText
			: defaultKind(category);
	const genreText = search.get('genre');
	const genre = v.safeParse(genreIdSchema, integerOf(genreText));
	const anime = category === 'anime';
	const year = integerOf(search.get('year'));
	const rating = integerOf(search.get('rating'));
	return {
		kind,
		genre: !anime && genre.success ? genre.output : undefined,
		animeGenre: anime && genreText !== null && isAnimeGenre(genreText) ? genreText : undefined,
		year: year !== undefined && year >= FIRST_YEAR && year <= currentYear ? year : undefined,
		minimumRating: rating !== undefined && MINIMUM_RATINGS.includes(rating) ? rating : undefined,
		sort: sortOf(search.get('sort'))
	};
}

/** The URL parameters that write `filters` for `category`, defaults left out. */
export function browseSearch(category: BrowseCategory, filters: BrowseFilters): URLSearchParams {
	const search = new URLSearchParams();
	if (filters.kind !== defaultKind(category)) search.set('kind', filters.kind);
	if (filters.genre !== undefined) search.set('genre', String(filters.genre));
	if (filters.animeGenre !== undefined) search.set('genre', filters.animeGenre);
	if (filters.year !== undefined) search.set('year', String(filters.year));
	if (filters.minimumRating !== undefined) search.set('rating', String(filters.minimumRating));
	if (filters.sort !== 'popularity') search.set('sort', filters.sort);
	return search;
}

/** The catalog's discover query for `filters` on the page of `category`. */
export function discoverQuery(category: BrowseCategory, filters: BrowseFilters): DiscoverQuery {
	return {
		kind: filters.kind,
		anime: category === 'anime',
		genre: filters.genre,
		animeGenre: filters.animeGenre,
		year: filters.year,
		minimumRating: filters.minimumRating,
		sort: filters.sort
	};
}
