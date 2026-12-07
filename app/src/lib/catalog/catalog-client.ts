/**
 * The catalog client: the one object the app asks for TMDB's data. It holds an endpoint per kind
 * of request, each with its own bounded cache ({@link CACHE_POLICIES}), and applies the rules on
 * every call with the current "today" and content filters, so a response cached yesterday is
 * judged by today's date and today's settings. Every method takes a {@link CatalogContext}
 * (SvelteKit's `fetch` and the navigation's `AbortSignal` in a `load` function) and returns a
 * {@link CatalogResult}, `aborted` once the signal aborts.
 *
 * @example
 * const catalog = new CatalogClient({
 * 	apiKey: PUBLIC_TMDB_API_KEY,
 * 	region: regionFromLocales(navigator.languages),
 * 	timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
 * 	clock: systemClock,
 * 	contentFilters: () => settings.contentFilters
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
import type { CatalogRules, ContentFilters, TitleAudience } from './content-rules.ts';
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
import { discoverRequest, trendingSeriesRequest, type DiscoverQuery } from './title-lists.ts';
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
	/** The user's content filters at the time of a call (they change with the settings). */
	readonly contentFilters: () => ContentFilters;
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
	readonly #contentFilters: () => ContentFilters;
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
		this.#contentFilters = options.contentFilters;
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

	/** The first page of the week's trending series. */
	trendingSeries(context: CatalogContext): Promise<CatalogResult<Page<TitleSummary>>> {
		return firstPage(
			this.#titlePages('tv', (page) => trendingSeriesRequest(page)),
			context
		);
	}

	/**
	 * The first page of a discover list: trending movies or anime, a genre's row, or browse with
	 * its filters and sort. The list keeps the date it started on for all its pages.
	 */
	discover(
		query: DiscoverQuery,
		context: CatalogContext
	): Promise<CatalogResult<Page<TitleSummary>>> {
		const { today: startedOn, filters } = this.#rules();
		const content = { today: startedOn, region: this.#region, includeAdult: filters.showAdult };
		return firstPage(
			this.#titlePages(query.kind, (page) => discoverRequest(query, content, page)),
			context
		);
	}

	/** The first page of the movies, series and people matching `query`; none for a blank one. */
	async search(query: string, context: CatalogContext): Promise<CatalogResult<Page<SearchResult>>> {
		const text = query.trim();
		if (text === '') return success({ items: [] });
		const includeAdult = this.#rules().filters.showAdult;
		return firstPage(async (page, pageContext) => {
			const request = searchRequest(text, includeAdult, page);
			const result = await this.#searchPages.get(request, pageContext);
			if (!result.ok) return result;
			const rules = this.#rules();
			return success({
				items: summaries(result.value.results, (item) => searchResult(item, rules)),
				totalPages: result.value.total_pages
			});
		}, context);
	}

	/**
	 * A movie's page; `notFound` when it doesn't exist, or isn't released for the user or hidden
	 * by their filters, unless it is loaded for a room.
	 */
	async movie(
		id: TmdbId,
		context: CatalogContext,
		audience: TitleAudience = 'browsing'
	): Promise<CatalogResult<MovieDetails>> {
		const result = await this.#movies.get(movieDetailsRequest(id), context);
		return result.ok ? movieDetails(result.value, this.#region, this.#rules(), audience) : result;
	}

	/**
	 * A series' page; `notFound` when it doesn't exist, or hasn't aired or is hidden by the
	 * user's filters, unless it is loaded for a room.
	 */
	async series(
		id: TmdbId,
		context: CatalogContext,
		audience: TitleAudience = 'browsing'
	): Promise<CatalogResult<SeriesDetails>> {
		const result = await this.#series.get(seriesDetailsRequest(id), context);
		return result.ok ? seriesDetails(result.value, this.#region, this.#rules(), audience) : result;
	}

	/**
	 * A season's episodes: the aired ones, or every one for a room. `notFound` when it doesn't
	 * exist, none has aired, or it holds the specials while they are hidden.
	 */
	async season(
		seriesId: TmdbId,
		seasonNumber: SeasonNumber,
		context: CatalogContext,
		audience: TitleAudience = 'browsing'
	): Promise<CatalogResult<Season>> {
		const result = await this.#seasons.get(seasonRequest(seriesId, seasonNumber), context);
		return result.ok ? season(result.value, seriesId, this.#rules(), audience) : result;
	}

	/** A person's page, with their aired titles. */
	async person(id: TmdbId, context: CatalogContext): Promise<CatalogResult<PersonDetails>> {
		const result = await this.#people.get(personRequest(id), context);
		return result.ok ? personDetails(result.value, this.#rules()) : result;
	}

	/** The user's "today": the day the rules judge what has aired by, in their time zone. */
	today(): CalendarDate {
		return today(this.#clock, this.#timeZone);
	}

	#rules(): CatalogRules {
		return { today: this.today(), filters: this.#contentFilters() };
	}

	/** The pages of a list of titles of `kind`, the rules applied with the day of each page. */
	#titlePages(kind: TitleKind, request: (page: number) => TmdbRequest): PageSource<TitleSummary> {
		return async (page, context) => {
			if (kind === 'movie') {
				const result = await this.#movieLists.get(request(page), context);
				if (!result.ok) return result;
				const rules = this.#rules();
				return success({
					items: summaries(result.value.results, (item) => movieSummary(item, rules)),
					totalPages: result.value.total_pages
				});
			}
			const result = await this.#seriesLists.get(request(page), context);
			if (!result.ok) return result;
			const rules = this.#rules();
			return success({
				items: summaries(result.value.results, (item) => seriesSummary(item, rules)),
				totalPages: result.value.total_pages
			});
		};
	}
}
