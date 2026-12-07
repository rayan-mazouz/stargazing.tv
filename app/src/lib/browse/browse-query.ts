/**
 * The browse pages' filters and sort, kept in the page's URL (`/movies?genre=18&sort=rating`) so
 * going back, reloading or sharing a link keeps them: reading them from the URL (anything
 * invalid falls back to its default), writing them back, and turning them into the catalog's
 * discover query.
 * @module
 */

import * as v from 'valibot';
import { genreIdSchema, type GenreId, type TitleKind } from '#lib/catalog/ids.ts';
import type { DiscoverQuery, DiscoverSort } from '#lib/catalog/title-lists.ts';

/** The browse pages: movies, series, and anime (movies or series). */
export type BrowseCategory = 'movies' | 'series' | 'anime';

const CATEGORIES: readonly BrowseCategory[] = ['movies', 'series', 'anime'];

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
	/** Movies or series; only the Anime page offers both. */
	readonly kind: TitleKind;
	readonly genre?: GenreId | undefined;
	readonly year?: number | undefined;
	readonly minimumRating?: number | undefined;
	readonly sort: DiscoverSort;
}

/** The kind of titles a category lists by default. */
function defaultKind(category: BrowseCategory): TitleKind {
	return category === 'movies' ? 'movie' : 'tv';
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
		category === 'anime' && (kindText === 'movie' || kindText === 'tv')
			? kindText
			: defaultKind(category);
	const genre = v.safeParse(genreIdSchema, integerOf(search.get('genre')));
	const year = integerOf(search.get('year'));
	const rating = integerOf(search.get('rating'));
	return {
		kind,
		genre: genre.success ? genre.output : undefined,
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
		year: filters.year,
		minimumRating: filters.minimumRating,
		sort: filters.sort
	};
}
