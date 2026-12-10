/**
 * Tests of the catalog client from end to end, against a fake `fetch` serving the recorded
 * fixtures: every operation, the requests it makes, its rules, and its failures.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { fixedClock } from '#lib/clock.ts';
import { tmdbApiKeySchema } from '#lib/configuration/public-configuration.ts';
import { CatalogClient } from './catalog-client.ts';
import { DEFAULT_CONTENT_FILTERS, type ContentFilters } from './content-rules.ts';
import { tmdbFixtureFetch, urlKey } from './fixtures/fake-fetch.ts';
import { recordedFixture, type RecordedFixtureName } from './fixtures/recorded-fixtures.ts';
import { tmdbId } from './fixtures/values.ts';
import { seasonNumberSchema } from './ids.ts';

const NAMES: readonly RecordedFixtureName[] = [
	'genres-movie',
	'genres-tv',
	'trending-movie',
	'trending-tv',
	'discover-anime-tv',
	'search-dune',
	'movie-spirited-away',
	'series-cyberpunk-edgerunners',
	'season-cyberpunk-edgerunners-1',
	'person-denis-villeneuve',
	'collection-dune'
];
const fixtures = NAMES.map((name) => recordedFixture(name));
const recordedOn = fixtures[0]?.recordedOn ?? '';

function setUp(filters: ContentFilters = DEFAULT_CONTENT_FILTERS): {
	catalog: CatalogClient;
	context: { fetch: typeof fetch; signal: AbortSignal };
	urls: URL[];
} {
	const { fetch, urls } = tmdbFixtureFetch(fixtures);
	const catalog = new CatalogClient({
		apiKey: v.parse(tmdbApiKeySchema, '0123456789abcdef0123456789abcdef'),
		timeZone: 'UTC',
		clock: fixedClock(`${recordedOn}T12:00:00Z`),
		contentFilters: () => filters
	});
	return { catalog, context: { fetch, signal: new AbortController().signal }, urls };
}

describe('CatalogClient', () => {
	it('lists the genres of movies and of series', async () => {
		const { catalog, context } = setUp();
		const movies = await catalog.genres('movie', context);
		const series = await catalog.genres('tv', context);
		expect(movies.ok && movies.value).toContainEqual({ id: 16, name: 'Animation' });
		expect(series.ok && series.value).toContainEqual({ id: 10759, name: 'Action & Adventure' });
	});

	it('lists the trending movies that are out, with a cursor to the next page', async () => {
		const { catalog, context, urls } = setUp();
		const result = await catalog.trending('movie', context);
		if (!result.ok) throw new Error('expected a page');
		expect(result.value.items).toHaveLength(18);
		expect(result.value.items.map((title) => title.id)).not.toContain(1003596);
		expect(result.value.items.map((title) => title.id)).not.toContain(1170608);
		expect(result.value.next).toBeDefined();
		expect(urls.map(urlKey)).toEqual(['/trending/movie/week?language=en-US&page=1']);
	});

	it('lists the trending series that have aired', async () => {
		const { catalog, context } = setUp();
		const result = await catalog.trending('tv', context);
		expect(result.ok && result.value.items).toHaveLength(19);
		expect(result.ok && result.value.items.map((title) => title.id)).not.toContain(224377);
	});

	it('lists anime series through discover', async () => {
		const { catalog, context, urls } = setUp();
		const result = await catalog.discover({ kind: 'tv', anime: true, sort: 'popularity' }, context);
		expect(result.ok && result.value.items.slice(0, 2).map((title) => title.name)).toEqual([
			'Pokémon',
			'Doraemon'
		]);
		expect(result.ok && result.value.items).toHaveLength(20);
		expect(Object.fromEntries(urls[0]?.searchParams ?? [])).toMatchObject({
			with_genres: '16',
			with_keywords: '210024',
			'first_air_date.lte': recordedOn
		});
	});

	it('searches movies, series and people, the query trimmed', async () => {
		const { catalog, context } = setUp();
		const result = await catalog.search('  dune ', context);
		expect(result.ok && result.value.items).toHaveLength(19);
		expect(result.ok && result.value.items[0]).toMatchObject({
			kind: 'movie',
			id: 438631,
			name: 'Dune'
		});
	});

	it('makes no request for a blank search', async () => {
		const { catalog, context, urls } = setUp();
		expect(await catalog.search('   ', context)).toEqual({ ok: true, value: { items: [] } });
		expect(urls).toHaveLength(0);
	});

	it('gets a movie in one request, and from the cache after', async () => {
		const { catalog, context, urls } = setUp();
		const first = await catalog.movie(tmdbId(129), context);
		const second = await catalog.movie(tmdbId(129), context);
		expect(first.ok && first.value.name).toBe('Spirited Away');
		expect(second).toEqual(first);
		expect(urls).toHaveLength(1);
		expect(urls[0]?.searchParams.get('append_to_response')).toBe(
			'release_dates,credits,videos,recommendations,keywords,images'
		);
	});

	it("gets a collection's released movies, from the cache the second time", async () => {
		const { catalog, context, urls } = setUp();
		const first = await catalog.collection(tmdbId(726871), context);
		const second = await catalog.collection(tmdbId(726871), context);
		expect(first.ok && first.value.map((title) => title.name)).toEqual(['Dune', 'Dune: Part Two']);
		expect(second).toEqual(first);
		expect(urls.map(urlKey)).toEqual(['/collection/726871?language=en-US']);
	});

	it('gets a series, a season and a person', async () => {
		const { catalog, context } = setUp();
		const series = await catalog.series(tmdbId(105248), context);
		const season = await catalog.season(tmdbId(105248), v.parse(seasonNumberSchema, 1), context);
		const person = await catalog.person(tmdbId(137427), context);
		expect(series.ok && series.value.name).toBe('Cyberpunk: Edgerunners');
		expect(season.ok && season.value.episodes).toHaveLength(10);
		expect(person.ok && person.value.name).toBe('Denis Villeneuve');
	});

	it('asks TMDB for adult results only when adult titles are shown', async () => {
		const hidden = setUp();
		await hidden.catalog.search('dune', hidden.context);
		expect(hidden.urls[0]?.searchParams.get('include_adult')).toBe('false');
		const shown = setUp({ ...DEFAULT_CONTENT_FILTERS, showAdult: true });
		await shown.catalog.discover({ kind: 'tv', anime: true, sort: 'popularity' }, shown.context);
		expect(shown.urls[0]?.searchParams.get('include_adult')).toBe('true');
	});

	it('returns aborted, without a request, once the signal has aborted', async () => {
		const { catalog, context, urls } = setUp();
		const controller = new AbortController();
		controller.abort();
		expect(
			await catalog.movie(tmdbId(129), { fetch: context.fetch, signal: controller.signal })
		).toEqual({ ok: false, error: { kind: 'aborted' } });
		expect(urls).toHaveLength(0);
	});

	it('returns notFound for a title TMDB does not have', async () => {
		const { catalog, context } = setUp();
		expect(await catalog.movie(tmdbId(999_999_999), context)).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});
	});
});
