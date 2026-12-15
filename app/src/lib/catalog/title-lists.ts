/**
 * The lists of titles the home and browse pages show, as requests to TMDB, and the rank of each
 * title in a discover list, by which the All page merges the movies' and the series' lists.
 *
 * - **Trending movies and series** come from TMDB's weekly trending lists. Those take no filters,
 *   so the rules (aired, the content filters) are applied to each page, and the cursor loads the next page
 *   when they empty one: trending titles are mostly out already, so this rarely happens.
 * - **Everything else** (trending anime, rows by genre, browse with filters and sorts) comes from
 *   TMDB's discover, which filters on the server: release date up to today (so the client's rule
 *   seldom drops anything), genre, year, minimum rating and, for anime, the Animation genre with
 *   the "anime" keyword, which trending can't filter on.
 * @module
 */

import * as v from 'valibot';
import { ANIMATION_GENRE_ID, ANIME_KEYWORD_ID } from './anime.ts';
import { ANIME_GENRES, type AnimeGenre } from './anime-genres.ts';
import type { CalendarDate } from './calendar-date.ts';
import type { GenreId, TitleKind } from './ids.ts';
import { movieItemEntries, seriesItemEntries, type TitleSummary } from './title-summary.ts';
import { optionalCountField } from './tmdb-fields.ts';
import type { TmdbRequest } from './tmdb-request.ts';

/** How a discover list is sorted, best first. */
export type DiscoverSort = 'popularity' | 'rating' | 'releaseDate';

/** The titles a discover list holds: movies, series, or both (the All page). */
export type DiscoverKind = TitleKind | 'all';

/** A list of titles filtered and sorted by TMDB's discover. */
export interface DiscoverQuery {
	readonly kind: DiscoverKind;
	/** Only anime (see `anime.ts`). */
	readonly anime?: boolean | undefined;
	/** Only titles of this genre. */
	readonly genre?: GenreId | undefined;
	/** Only anime of this genre (see `anime-genres.ts`); with `anime` only. */
	readonly animeGenre?: AnimeGenre | undefined;
	/** Only titles released (movies) or first aired (series) this year. */
	readonly year?: number | undefined;
	/** Only titles rated this or higher, from 0 to 10. */
	readonly minimumRating?: number | undefined;
	readonly sort: DiscoverSort;
}

/** A discover list of one kind of title, which one of TMDB's lists answers. */
export interface KindDiscoverQuery extends DiscoverQuery {
	readonly kind: TitleKind;
}

/** The content a discover request lets TMDB include. */
export interface DiscoverContent {
	/** The day of the newest titles. */
	readonly today: CalendarDate;
	/** Whether TMDB includes adult titles. */
	readonly includeAdult: boolean;
}

/**
 * The votes a title needs to be ranked by its rating, or kept by a minimum rating: without it, a
 * title rated 10 by two people would top every list.
 */
export const MINIMUM_VOTES_FOR_RATING = 100;

/** The request for page `page` of the week's trending titles of `kind`. */
export function trendingRequest(kind: TitleKind, page: number): TmdbRequest {
	return { path: `/trending/${kind}/week`, parameters: { page: String(page) } };
}

const SORT_PARAMETERS: Readonly<Record<TitleKind, Readonly<Record<DiscoverSort, string>>>> = {
	movie: {
		popularity: 'popularity.desc',
		rating: 'vote_average.desc',
		releaseDate: 'primary_release_date.desc'
	},
	tv: {
		popularity: 'popularity.desc',
		rating: 'vote_average.desc',
		releaseDate: 'first_air_date.desc'
	}
};

/** The request for page `page` of the discover list `query`, of titles out by `content.today`. */
export function discoverRequest(
	query: KindDiscoverQuery,
	content: DiscoverContent,
	page: number
): TmdbRequest {
	const { today } = content;
	const parameters: Record<string, string> = {
		include_adult: String(content.includeAdult),
		sort_by: SORT_PARAMETERS[query.kind][query.sort],
		page: String(page)
	};
	if (query.kind === 'movie') {
		parameters['include_video'] = 'false';
		parameters['primary_release_date.lte'] = today;
		if (query.year !== undefined) parameters['primary_release_year'] = String(query.year);
	} else {
		parameters['include_null_first_air_dates'] = 'false';
		parameters['first_air_date.lte'] = today;
		if (query.year !== undefined) parameters['first_air_date_year'] = String(query.year);
	}
	const genres = new Set<GenreId>();
	if (query.anime === true) genres.add(ANIMATION_GENRE_ID);
	if (query.genre !== undefined) genres.add(query.genre);
	// A comma joins the genres with AND: an anime of the chosen genre.
	if (genres.size > 0) parameters['with_genres'] = [...genres].join(',');
	if (query.anime === true) {
		// A comma joins the keywords with AND: an anime of the chosen anime genre.
		const keywords = [ANIME_KEYWORD_ID];
		if (query.animeGenre !== undefined) keywords.push(ANIME_GENRES[query.animeGenre]);
		parameters['with_keywords'] = keywords.join(',');
	}
	if (query.minimumRating !== undefined) {
		parameters['vote_average.gte'] = String(query.minimumRating);
	}
	if (query.sort === 'rating' || query.minimumRating !== undefined) {
		parameters['vote_count.gte'] = String(MINIMUM_VOTES_FOR_RATING);
	}
	return { path: `/discover/${query.kind}`, parameters };
}

/** Validates a movie in TMDB's lists, with its popularity, by which lists rank it. */
export const listedMovieSchema = v.object({ ...movieItemEntries, popularity: optionalCountField });

/** Validates a series in TMDB's lists, with its popularity, by which lists rank it. */
export const listedSeriesSchema = v.object({
	...seriesItemEntries,
	popularity: optionalCountField
});

/** What TMDB ranks a title by in its lists, as its validated list item gives it. */
export interface RankFields {
	readonly popularity?: number | undefined;
	readonly vote_average?: number | undefined;
}

/**
 * The value `sort` ranks `title` by, higher first, as TMDB's discover sorts it: its popularity,
 * its average rating, or its release date (a movie's, a series' first air date) in milliseconds.
 * A title missing the value ranks last.
 */
export function discoverRank(sort: DiscoverSort, fields: RankFields, title: TitleSummary): number {
	switch (sort) {
		case 'popularity':
			return fields.popularity ?? 0;
		case 'rating':
			return fields.vote_average ?? 0;
		case 'releaseDate':
			return Date.parse(title.releaseDate);
		default: {
			const unknownSort: never = sort;
			return unknownSort;
		}
	}
}
