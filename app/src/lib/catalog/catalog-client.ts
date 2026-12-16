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
import { allGenres, matchingGenre } from './all-genres.ts';
import type { CatalogResult } from './catalog-error.ts';
import { collectionMovies, collectionRequest, collectionSchema } from './collection.ts';
import type { CatalogRules, ContentFilters, TitleAudience } from './content-rules.ts';
import { genreListSchema, type Genre } from './genres.ts';
import type { SeasonNumber, TitleKind, TmdbId } from './ids.ts';
import { keywordSearchRequest, keywordSearchSchema, type Keyword } from './keywords.ts';
import { firstPage, type ListItem, type Page, type PageSource } from './list-cursor.ts';
import { mergedFirstPage, ranked, type Ranked } from './merged-list.ts';
import {
	movieDetails,
	movieDetailsRequest,
	movieDetailsSchema,
	type MovieDetails
} from './movie-details.ts';
import { personDetails, personRequest, personSchema, type PersonDetails } from './person.ts';
import {
	inScope,
	personSearchRequest,
	personSearchSchema,
	searchPageSchema,
	searchRequest,
	searchResult,
	type FoundPerson,
	type SearchResult,
	type SearchScope
} from './search.ts';
import { season, seasonRequest, seasonSchema, type Season } from './season.ts';
import {
	seriesDetails,
	seriesDetailsRequest,
	seriesDetailsSchema,
	type SeriesDetails
} from './series-details.ts';
import {
	discoverRank,
	discoverRequest,
	listedMovieSchema,
	listedSeriesSchema,
	trendingRequest,
	type DiscoverContent,
	type DiscoverKind,
	type DiscoverQuery,
	type KindDiscoverQuery,
	type RankFields
} from './title-lists.ts';
import { movieSummary, seriesSummary, type TitleSummary } from './title-summary.ts';
import { topicKinds, topicRequest, type TitleTopic } from './topic-lists.ts';
import { TmdbEndpoint, type CachePolicy, type CatalogContext } from './tmdb-endpoint.ts';
import { pageOf } from './tmdb-fields.ts';
import type { TmdbRequest } from './tmdb-request.ts';

const MINUTE_MS = 60_000;

const movieListSchema = pageOf(listedMovieSchema);

const seriesListSchema = pageOf(listedSeriesSchema);

const TITLE_KINDS: readonly TitleKind[] = ['movie', 'tv'];

/** A title of a list as the list shows it. */
function asListed(title: TitleSummary): TitleSummary {
	return title;
}

/**
 * How long each kind of response is cached, and how many are kept. Entries are small (schemas
 * keep only the fields the app shows, credits are capped), so the limits bound memory to a few
 * megabytes on a cheap phone.
 *
 * - Genre lists change about once a year: a day.
 * - Lists (trending, discover) shift during the day: 15 minutes, enough for going back and forth
 *   between pages without reloading them, short enough that a session sees the lists move.
 * - Search results: 10 minutes, for editing a query back to an earlier one.
 * - Keywords found by name: an hour. TMDB's keywords seldom change.
 * - Title, season, person and collection pages: an hour. They seldom change, and the rules run
 *   on every call with the current date, so an episode airing within that hour still appears on
 *   time if TMDB listed it before.
 */
export const CACHE_POLICIES = {
	genres: { maximumEntries: 2, timeToLiveMs: 24 * 60 * MINUTE_MS },
	lists: { maximumEntries: 100, timeToLiveMs: 15 * MINUTE_MS },
	search: { maximumEntries: 50, timeToLiveMs: 10 * MINUTE_MS },
	keywords: { maximumEntries: 50, timeToLiveMs: 60 * MINUTE_MS },
	titles: { maximumEntries: 30, timeToLiveMs: 60 * MINUTE_MS },
	seasons: { maximumEntries: 30, timeToLiveMs: 60 * MINUTE_MS },
	people: { maximumEntries: 30, timeToLiveMs: 60 * MINUTE_MS },
	collections: { maximumEntries: 30, timeToLiveMs: 60 * MINUTE_MS }
} as const satisfies Record<string, CachePolicy>;

/** What the catalog client is created with. */
export interface CatalogOptions {
	readonly apiKey: TmdbApiKey;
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
	readonly #timeZone: string;
	readonly #clock: Clock;
	readonly #contentFilters: () => ContentFilters;
	readonly #genres: TmdbEndpoint<v.InferOutput<typeof genreListSchema>>;
	readonly #movieLists: TmdbEndpoint<v.InferOutput<typeof movieListSchema>>;
	readonly #seriesLists: TmdbEndpoint<v.InferOutput<typeof seriesListSchema>>;
	readonly #searchPages: TmdbEndpoint<v.InferOutput<typeof searchPageSchema>>;
	readonly #keywords: TmdbEndpoint<v.InferOutput<typeof keywordSearchSchema>>;
	readonly #peopleFound: TmdbEndpoint<v.InferOutput<typeof personSearchSchema>>;
	readonly #movies: TmdbEndpoint<v.InferOutput<typeof movieDetailsSchema>>;
	readonly #series: TmdbEndpoint<v.InferOutput<typeof seriesDetailsSchema>>;
	readonly #seasons: TmdbEndpoint<v.InferOutput<typeof seasonSchema>>;
	readonly #people: TmdbEndpoint<v.InferOutput<typeof personSchema>>;
	readonly #collections: TmdbEndpoint<v.InferOutput<typeof collectionSchema>>;

	constructor(options: CatalogOptions) {
		this.#timeZone = options.timeZone;
		this.#clock = options.clock;
		this.#contentFilters = options.contentFilters;
		const connection = { apiKey: options.apiKey, clock: options.clock };
		this.#genres = new TmdbEndpoint(connection, genreListSchema, CACHE_POLICIES.genres);
		this.#movieLists = new TmdbEndpoint(connection, movieListSchema, CACHE_POLICIES.lists);
		this.#seriesLists = new TmdbEndpoint(connection, seriesListSchema, CACHE_POLICIES.lists);
		this.#searchPages = new TmdbEndpoint(connection, searchPageSchema, CACHE_POLICIES.search);
		this.#keywords = new TmdbEndpoint(connection, keywordSearchSchema, CACHE_POLICIES.keywords);
		this.#peopleFound = new TmdbEndpoint(connection, personSearchSchema, CACHE_POLICIES.search);
		this.#movies = new TmdbEndpoint(connection, movieDetailsSchema, CACHE_POLICIES.titles);
		this.#series = new TmdbEndpoint(connection, seriesDetailsSchema, CACHE_POLICIES.titles);
		this.#seasons = new TmdbEndpoint(connection, seasonSchema, CACHE_POLICIES.seasons);
		this.#people = new TmdbEndpoint(connection, personSchema, CACHE_POLICIES.people);
		this.#collections = new TmdbEndpoint(connection, collectionSchema, CACHE_POLICIES.collections);
	}

	/**
	 * The genres of movies or of series, in TMDB's order (alphabetical), or of both (the All page,
	 * see `all-genres`), by name.
	 */
	async genres(
		kind: DiscoverKind,
		context: CatalogContext
	): Promise<CatalogResult<readonly Genre[]>> {
		if (kind === 'all') {
			const [movies, series] = await Promise.all([
				this.genres('movie', context),
				this.genres('tv', context)
			]);
			if (!movies.ok) return movies;
			if (!series.ok) return series;
			return success(allGenres(movies.value, series.value));
		}
		const result = await this.#genres.get({ path: `/genre/${kind}/list` }, context);
		return result.ok ? success(result.value.genres) : result;
	}

	/** The first page of the week's trending movies or series. */
	trending(kind: TitleKind, context: CatalogContext): Promise<CatalogResult<Page<TitleSummary>>> {
		return firstPage(
			this.#titlePages(kind, (page) => trendingRequest(kind, page), asListed),
			context
		);
	}

	/**
	 * The first page of a discover list: anime, a genre's row, or browse with its filters and
	 * sort; for the All page, movies and series merged in the order of the sort (see
	 * `merged-list`). The list keeps the date it started on for all its pages.
	 */
	async discover(
		query: DiscoverQuery,
		context: CatalogContext
	): Promise<CatalogResult<Page<TitleSummary>>> {
		const { today: startedOn, filters } = this.rules();
		const content = { today: startedOn, includeAdult: filters.showAdult };
		const { kind } = query;
		if (kind !== 'all') {
			const kindQuery: KindDiscoverQuery = { ...query, kind };
			return firstPage(
				this.#titlePages(kind, (page) => discoverRequest(kindQuery, content, page), asListed),
				context
			);
		}
		const sources = await Promise.all(
			TITLE_KINDS.map((titleKind) => this.#rankedSource(titleKind, query, content, context))
		);
		const lists: PageSource<Ranked<TitleSummary>>[] = [];
		for (const source of sources) {
			if (!source.ok) return source;
			if (source.value !== undefined) lists.push(source.value);
		}
		return mergedFirstPage(lists, context);
	}

	/**
	 * The first page of what matches `query` by name among `scope` (movies, series and people for
	 * `all`), only the results `keep` keeps; none for a blank query.
	 */
	async search(
		query: string,
		context: CatalogContext,
		scope: SearchScope = 'all',
		keep: (result: SearchResult) => boolean = () => true
	): Promise<CatalogResult<Page<SearchResult>>> {
		const text = query.trim();
		if (text === '') return success({ items: [] });
		const includeAdult = this.rules().filters.showAdult;
		return firstPage(async (page, pageContext) => {
			const request = searchRequest(text, includeAdult, page);
			const result = await this.#searchPages.get(request, pageContext);
			if (!result.ok) return result;
			const rules = this.rules();
			return success({
				items: summaries(result.value.results, (item) => searchResult(item, rules)).filter(
					(found) => inScope(found, scope) && keep(found)
				),
				totalPages: result.value.total_pages
			});
		}, context);
	}

	/**
	 * The people named `query` (the first page, most popular first), adult performers only with
	 * "Show adult titles" on; none for a blank query.
	 */
	async people(
		query: string,
		context: CatalogContext
	): Promise<CatalogResult<readonly FoundPerson[]>> {
		const text = query.trim();
		if (text === '') return success([]);
		const { showAdult } = this.rules().filters;
		const result = await this.#peopleFound.get(personSearchRequest(text, showAdult), context);
		if (!result.ok) return result;
		return success(
			result.value.results
				.filter((person) => showAdult || !person.adult)
				.map(({ id, name, popularity }) => ({ id, name, popularity: popularity ?? 0 }))
		);
	}

	/** TMDB's keywords whose name matches `text` (the first page, closest first); none when blank. */
	async keywords(
		text: string,
		context: CatalogContext
	): Promise<CatalogResult<readonly Keyword[]>> {
		const trimmed = text.trim();
		if (trimmed === '') return success([]);
		const result = await this.#keywords.get(keywordSearchRequest(trimmed), context);
		return result.ok ? success(result.value.results) : result;
	}

	/**
	 * The first page of the titles about `topic`, its kinds merged in the order of its sort; an
	 * empty list when it can list no kind (see `topicKinds`). The list keeps the date it started on
	 * for all its pages.
	 */
	topic(topic: TitleTopic, context: CatalogContext): Promise<CatalogResult<Page<TitleSummary>>> {
		const { today: startedOn, filters } = this.rules();
		const content = { today: startedOn, includeAdult: filters.showAdult };
		const kinds = topicKinds(topic);
		const [onlyKind] = kinds;
		if (onlyKind === undefined) return Promise.resolve(success({ items: [] }));
		if (kinds.length === 1) {
			return firstPage(
				this.#titlePages(
					onlyKind,
					(page) => topicRequest(onlyKind, topic, content, page),
					asListed
				),
				context
			);
		}
		return mergedFirstPage(
			kinds.map((kind) =>
				this.#titlePages(
					kind,
					(page) => topicRequest(kind, topic, content, page),
					(title, fields) => ranked(title, discoverRank(topic.sort, fields, title))
				)
			),
			context
		);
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
		return result.ok ? movieDetails(result.value, this.rules(), audience) : result;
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
		return result.ok ? seriesDetails(result.value, this.rules(), audience) : result;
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
		return result.ok ? season(result.value, seriesId, this.rules(), audience) : result;
	}

	/** A person's page, with their aired titles. */
	async person(id: TmdbId, context: CatalogContext): Promise<CatalogResult<PersonDetails>> {
		const result = await this.#people.get(personRequest(id), context);
		return result.ok ? personDetails(result.value, this.rules()) : result;
	}

	/** A collection's released movies, oldest first, through the content filters. */
	async collection(
		id: TmdbId,
		context: CatalogContext
	): Promise<CatalogResult<readonly TitleSummary[]>> {
		const result = await this.#collections.get(collectionRequest(id), context);
		return result.ok ? success(collectionMovies(result.value, this.rules())) : result;
	}

	/** The user's "today": the day the rules judge what has aired by, in their time zone. */
	today(): CalendarDate {
		return today(this.#clock, this.#timeZone);
	}

	/** The rules as they are now: the user's "today" and content filters. */
	rules(): CatalogRules {
		return { today: this.today(), filters: this.#contentFilters() };
	}

	/**
	 * The All page's list of `kind` for `query`, each title ranked by its sort; `undefined` when
	 * the genre chosen leaves that kind out (see `all-genres`).
	 */
	async #rankedSource(
		kind: TitleKind,
		query: DiscoverQuery,
		content: DiscoverContent,
		context: CatalogContext
	): Promise<CatalogResult<PageSource<Ranked<TitleSummary>> | undefined>> {
		let { genre } = query;
		if (genre !== undefined) {
			const genres = await this.genres(kind, context);
			if (!genres.ok) return genres;
			genre = matchingGenre(genre, genres.value);
			if (genre === undefined) return success(undefined);
		}
		const kindQuery: KindDiscoverQuery = { ...query, kind, genre };
		return success(
			this.#titlePages(
				kind,
				(page) => discoverRequest(kindQuery, content, page),
				(title, fields) => ranked(title, discoverRank(query.sort, fields, title))
			)
		);
	}

	/**
	 * The pages of a list of titles of `kind`, the rules applied with the day of each page, each
	 * title as `entry` makes it from its summary and the fields TMDB ranks it by.
	 */
	#titlePages<Item extends ListItem>(
		kind: TitleKind,
		request: (page: number) => TmdbRequest,
		entry: (title: TitleSummary, fields: RankFields) => Item
	): PageSource<Item> {
		return async (page, context) => {
			if (kind === 'movie') {
				const result = await this.#movieLists.get(request(page), context);
				if (!result.ok) return result;
				const rules = this.rules();
				return success({
					items: summaries(result.value.results, (item) => {
						const title = movieSummary(item, rules);
						return title === undefined ? undefined : entry(title, item);
					}),
					totalPages: result.value.total_pages
				});
			}
			const result = await this.#seriesLists.get(request(page), context);
			if (!result.ok) return result;
			const rules = this.rules();
			return success({
				items: summaries(result.value.results, (item) => {
					const title = seriesSummary(item, rules);
					return title === undefined ? undefined : entry(title, item);
				}),
				totalPages: result.value.total_pages
			});
		};
	}
}
