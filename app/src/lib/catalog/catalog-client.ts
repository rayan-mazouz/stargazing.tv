/**
 * The catalog client: the one object the app asks for TMDB's data. It holds an endpoint per kind
 * of request, each with its own bounded cache ({@link CACHE_POLICIES}), and applies the rules on
 * every call with the current "today", so a response cached yesterday is judged by today's date. Every method takes a {@link CatalogContext}
 * (SvelteKit's `fetch` and the navigation's `AbortSignal` in a `load` function) and returns a
 * {@link CatalogResult}; when the signal aborts, the method rejects with its reason, as `fetch`
 * does.
 *
 * @example
 * const catalog = new CatalogClient({
 * 	apiKey: PUBLIC_TMDB_API_KEY,
 * 	region: regionFromLocales(navigator.languages),
 * 	timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
 * 	clock: systemClock
 * });
 * const movie = await catalog.movie(id, { fetch, signal });
 * @module
 */

import type * as v from 'valibot';
import type { Clock } from '#lib/clock.ts';
import type { TmdbApiKey } from '#lib/configuration/public-configuration.ts';
import { success } from '#lib/result.ts';
import { today, type CalendarDate } from './calendar-date.ts';
import type { CatalogResult } from './catalog-error.ts';
import { genreListSchema, type Genre } from './genres.ts';
import type { SeasonNumber, TitleKind, TmdbId } from './ids.ts';
import { firstPage, type Page, type PageSource } from './list-cursor.ts';
import {
	movieDetails,
	movieDetailsRequest,
	movieDetailsSchema,
	type MovieDetails
} from './movie-details.ts';
import { personDetails, personRequest, personSchema, type PersonDetails } from './person.ts';
import type { RegionCode } from './region.ts';
import { searchPageSchema, searchRequest, searchResult, type SearchResult } from './search.ts';
import { season, seasonRequest, seasonSchema, type Season } from './season.ts';
import {
	seriesDetails,
	seriesDetailsRequest,
	seriesDetailsSchema,
	type SeriesDetails
} from './series-details.ts';
import { discoverRequest, trendingRequest, type DiscoverQuery } from './title-lists.ts';
import {
	movieItemSchema,
	movieSummary,
	seriesItemSchema,
	seriesSummary,
	type TitleSummary
} from './title-summary.ts';
import { TmdbEndpoint, type CachePolicy, type CatalogContext } from './tmdb-endpoint.ts';
import { pageOf } from './tmdb-fields.ts';
import type { TmdbRequest } from './tmdb-request.ts';

const MINUTE_MS = 60_000;

const movieListSchema = pageOf(movieItemSchema);

const seriesListSchema = pageOf(seriesItemSchema);

/**
 * How long each kind of response is cached, and how many are kept. Entries are small (schemas
 * keep only the fields the app shows, credits are capped), so the limits bound memory to a few
 * megabytes on a cheap phone.
 *
 * - Genre lists change about once a year: a day.
 * - Lists (trending, discover) shift during the day: 15 minutes, enough for going back and forth
 *   between pages without reloading them, short enough that a session sees the lists move.
 * - Search results: 10 minutes, for editing a query back to an earlier one.
 * - Title, season and person pages: an hour. They seldom change, and the rules run on every call
 *   with the current date, so an episode airing within that hour still appears on time if TMDB
 *   listed it before.
 */
export const CACHE_POLICIES = {
	genres: { maximumEntries: 2, timeToLiveMs: 24 * 60 * MINUTE_MS },
	lists: { maximumEntries: 100, timeToLiveMs: 15 * MINUTE_MS },
	search: { maximumEntries: 50, timeToLiveMs: 10 * MINUTE_MS },
	titles: { maximumEntries: 30, timeToLiveMs: 60 * MINUTE_MS },
	seasons: { maximumEntries: 30, timeToLiveMs: 60 * MINUTE_MS },
	people: { maximumEntries: 30, timeToLiveMs: 60 * MINUTE_MS }
} as const satisfies Record<string, CachePolicy>;

/** What the catalog client is created with. */
export interface CatalogOptions {
	readonly apiKey: TmdbApiKey;
	/** The user's region: which release dates and content ratings apply. */
	readonly region: RegionCode;
	/** The user's IANA time zone: when "today" starts. */
	readonly timeZone: string;
	readonly clock: Clock;
}

/** Keeps the items `toSummary` maps, dropping those it rejects. */
function summaries<Item, Summary>(
	items: readonly Item[],
	toSummary: (item: Item) => Summary | undefined
): Summary[] {
	return items.flatMap((item) => {
		const summary = toSummary(item);
		return summary === undefined ? [] : [summary];
	});
}

/** The client of TMDB's API. Create one for the app and share it. */
export class CatalogClient {
	readonly #region: RegionCode;
	readonly #timeZone: string;
	readonly #clock: Clock;
	readonly #genres: TmdbEndpoint<v.InferOutput<typeof genreListSchema>>;
	readonly #movieLists: TmdbEndpoint<v.InferOutput<typeof movieListSchema>>;
	readonly #seriesLists: TmdbEndpoint<v.InferOutput<typeof seriesListSchema>>;
	readonly #searchPages: TmdbEndpoint<v.InferOutput<typeof searchPageSchema>>;
	readonly #movies: TmdbEndpoint<v.InferOutput<typeof movieDetailsSchema>>;
	readonly #series: TmdbEndpoint<v.InferOutput<typeof seriesDetailsSchema>>;
	readonly #seasons: TmdbEndpoint<v.InferOutput<typeof seasonSchema>>;
	readonly #people: TmdbEndpoint<v.InferOutput<typeof personSchema>>;

	constructor(options: CatalogOptions) {
		this.#region = options.region;
		this.#timeZone = options.timeZone;
		this.#clock = options.clock;
		const connection = { apiKey: options.apiKey, clock: options.clock };
		this.#genres = new TmdbEndpoint(connection, genreListSchema, CACHE_POLICIES.genres);
		this.#movieLists = new TmdbEndpoint(connection, movieListSchema, CACHE_POLICIES.lists);
		this.#seriesLists = new TmdbEndpoint(connection, seriesListSchema, CACHE_POLICIES.lists);
		this.#searchPages = new TmdbEndpoint(connection, searchPageSchema, CACHE_POLICIES.search);
		this.#movies = new TmdbEndpoint(connection, movieDetailsSchema, CACHE_POLICIES.titles);
		this.#series = new TmdbEndpoint(connection, seriesDetailsSchema, CACHE_POLICIES.titles);
		this.#seasons = new TmdbEndpoint(connection, seasonSchema, CACHE_POLICIES.seasons);
		this.#people = new TmdbEndpoint(connection, personSchema, CACHE_POLICIES.people);
	}

	/** The genres of movies or of series, in TMDB's order (alphabetical). */
	async genres(kind: TitleKind, context: CatalogContext): Promise<CatalogResult<readonly Genre[]>> {
		const result = await this.#genres.get({ path: `/genre/${kind}/list` }, context);
		return result.ok ? success(result.value.genres) : result;
	}

	/** The first page of the week's trending movies or series. */
	trending(kind: TitleKind, context: CatalogContext): Promise<CatalogResult<Page<TitleSummary>>> {
		return firstPage(
			this.#titlePages(kind, (page) => trendingRequest(kind, page)),
			context
		);
	}

	/**
	 * The first page of a discover list: anime, a genre's row, or browse with its filters and
	 * sort. The list keeps the date it started on for all its pages.
	 */
	discover(
		query: DiscoverQuery,
		context: CatalogContext
	): Promise<CatalogResult<Page<TitleSummary>>> {
		const startedOn = this.#today();
		return firstPage(
			this.#titlePages(query.kind, (page) => discoverRequest(query, startedOn, page)),
			context
		);
	}

	/** The first page of the movies, series and people matching `query`; none for a blank one. */
	async search(query: string, context: CatalogContext): Promise<CatalogResult<Page<SearchResult>>> {
		const text = query.trim();
		if (text === '') return success({ items: [] });
		return firstPage(async (page, pageContext) => {
			const result = await this.#searchPages.get(searchRequest(text, page), pageContext);
			if (!result.ok) return result;
			const day = this.#today();
			return success({
				items: summaries(result.value.results, (item) => searchResult(item, day)),
				totalPages: result.value.total_pages
			});
		}, context);
	}

	/** A movie's page; `notFound` when it doesn't exist or isn't released for the user. */
	async movie(id: TmdbId, context: CatalogContext): Promise<CatalogResult<MovieDetails>> {
		const result = await this.#movies.get(movieDetailsRequest(id), context);
		return result.ok ? movieDetails(result.value, this.#region, this.#today()) : result;
	}

	/** A series' page; `notFound` when it doesn't exist or hasn't aired. */
	async series(id: TmdbId, context: CatalogContext): Promise<CatalogResult<SeriesDetails>> {
		const result = await this.#series.get(seriesDetailsRequest(id), context);
		return result.ok ? seriesDetails(result.value, this.#region, this.#today()) : result;
	}

	/** A season's aired episodes; `notFound` when it doesn't exist or none has aired. */
	async season(
		seriesId: TmdbId,
		seasonNumber: SeasonNumber,
		context: CatalogContext
	): Promise<CatalogResult<Season>> {
		const result = await this.#seasons.get(seasonRequest(seriesId, seasonNumber), context);
		return result.ok ? season(result.value, seriesId, this.#today()) : result;
	}

	/** A person's page, with their aired titles. */
	async person(id: TmdbId, context: CatalogContext): Promise<CatalogResult<PersonDetails>> {
		const result = await this.#people.get(personRequest(id), context);
		return result.ok ? personDetails(result.value, this.#today()) : result;
	}

	#today(): CalendarDate {
		return today(this.#clock, this.#timeZone);
	}

	/** The pages of a list of titles of `kind`, the rules applied with the day of each page. */
	#titlePages(kind: TitleKind, request: (page: number) => TmdbRequest): PageSource<TitleSummary> {
		return async (page, context) => {
			const day = this.#today();
			if (kind === 'movie') {
				const result = await this.#movieLists.get(request(page), context);
				if (!result.ok) return result;
				return success({
					items: summaries(result.value.results, (item) => movieSummary(item, day)),
					totalPages: result.value.total_pages
				});
			}
			const result = await this.#seriesLists.get(request(page), context);
			if (!result.ok) return result;
			return success({
				items: summaries(result.value.results, (item) => seriesSummary(item, day)),
				totalPages: result.value.total_pages
			});
		};
	}
}
