/**
 * The lists of titles the home and browse pages show, as requests to TMDB.
 *
 * - **Trending series** come from TMDB's weekly trending list. It takes no filters, so the rules
 *   (aired, the content filters) are applied to each page, and the cursor loads the next page
 *   when they empty one. A series' list item carries its first air date, the date its page is
 *   judged by, so the list and the page agree.
 * - **Everything else** (trending movies and anime, rows by genre, browse with filters and sorts)
 *   comes from TMDB's discover, sorted by popularity for the trending rows (TMDB's popularity is
 *   its daily measure of what is watched now). Discover filters on the server: a movie only with
 *   a public release in the user's region by today, the rule its page applies, which a list item
 *   can't show (its date is the earliest anywhere); a series by its first air date; genre, year,
 *   minimum rating and, for anime, the Animation genre with the "anime" keyword.
 * @module
 */

import { PUBLIC_RELEASE_TYPES } from './aired.ts';
import { ANIMATION_GENRE_ID, ANIME_KEYWORD_ID } from './anime.ts';
import type { CalendarDate } from './calendar-date.ts';
import type { GenreId, TitleKind } from './ids.ts';
import type { RegionCode } from './region.ts';
import type { TmdbRequest } from './tmdb-request.ts';

/** How a discover list is sorted, best first. */
export type DiscoverSort = 'popularity' | 'rating' | 'releaseDate';

/** A list of titles filtered and sorted by TMDB's discover. */
export interface DiscoverQuery {
	readonly kind: TitleKind;
	/** Only anime (see `anime.ts`). */
	readonly anime?: boolean | undefined;
	/** Only titles of this genre. */
	readonly genre?: GenreId | undefined;
	/** Only titles released (movies) or first aired (series) this year. */
	readonly year?: number | undefined;
	/** Only titles rated this or higher, from 0 to 10. */
	readonly minimumRating?: number | undefined;
	readonly sort: DiscoverSort;
}

/** The content a discover request lets TMDB include. */
export interface DiscoverContent {
	/** The day of the newest titles. */
	readonly today: CalendarDate;
	/** The user's region, whose release dates decide when a movie is out. */
	readonly region: RegionCode;
	/** Whether TMDB includes adult titles. */
	readonly includeAdult: boolean;
}

/**
 * The votes a title needs to be ranked by its rating, or kept by a minimum rating: without it, a
 * title rated 10 by two people would top every list.
 */
export const MINIMUM_VOTES_FOR_RATING = 100;

/** The request for page `page` of the week's trending series. */
export function trendingSeriesRequest(page: number): TmdbRequest {
	return { path: '/trending/tv/week', parameters: { page: String(page) } };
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

/**
 * The request for page `page` of the discover list `query`, of titles out by `content.today`:
 * movies with a public release (any type but a premiere) in `content.region` by then, as their
 * pages require; series first aired by then.
 */
export function discoverRequest(
	query: DiscoverQuery,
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
		parameters['region'] = content.region;
		// A pipe joins the types with OR: any public release in the region, out by today.
		parameters['with_release_type'] = PUBLIC_RELEASE_TYPES.join('|');
		parameters['release_date.lte'] = today;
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
	if (query.anime === true) parameters['with_keywords'] = String(ANIME_KEYWORD_ID);
	if (query.minimumRating !== undefined) {
		parameters['vote_average.gte'] = String(query.minimumRating);
	}
	if (query.sort === 'rating' || query.minimumRating !== undefined) {
		parameters['vote_count.gte'] = String(MINIMUM_VOTES_FOR_RATING);
	}
	return { path: `/discover/${query.kind}`, parameters };
}
