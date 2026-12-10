/**
 * Tests of the catalog client's All list (`discover` with `kind: 'all'`) against a fake TMDB:
 * movies and series merged by the sort's rank, the rules applied to both, and a genre filtering
 * each kind by its own id, by its series pair, or leaving a kind out.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { fixedClock } from '#lib/clock.ts';
import { tmdbApiKeySchema } from '#lib/configuration/public-configuration.ts';
import { CatalogClient } from './catalog-client.ts';
import { DEFAULT_CONTENT_FILTERS } from './content-rules.ts';
import { fakeFetch, jsonResponse } from './fixtures/fake-fetch.ts';
import { recordedFixture } from './fixtures/recorded-fixtures.ts';
import { genreId } from './fixtures/values.ts';

const TODAY = '2026-12-07';

function listPage(results: readonly object[]): object {
	return { page: 1, results, total_pages: 1, total_results: results.length };
}

const movieA = {
	id: 1,
	title: 'Movie A',
	release_date: '2026-01-10',
	popularity: 90,
	vote_average: 6.1
};
const movieB = {
	id: 2,
	title: 'Movie B',
	release_date: '2025-05-02',
	popularity: 40,
	vote_average: 8.4
};
// Not released yet: the rules drop it.
const movieC = {
	id: 3,
	title: 'Movie C',
	release_date: '2027-03-01',
	popularity: 35,
	vote_average: 7
};
const movieD = {
	id: 4,
	title: 'Movie D',
	release_date: '2024-11-20',
	popularity: 10,
	vote_average: 5.5
};
const seriesE = {
	id: 7,
	name: 'Series E',
	first_air_date: '2026-06-01',
	popularity: 60,
	vote_average: 7.9
};
// Adult, hidden by the default filters.
const seriesF = {
	id: 8,
	name: 'Series F',
	first_air_date: '2026-02-01',
	popularity: 50,
	adult: true
};
const seriesG = {
	id: 9,
	name: 'Series G',
	first_air_date: '2023-09-15',
	popularity: 20,
	vote_average: 9
};

/** Each list in the order TMDB sorts it by each `sort_by`. */
const LISTS: Readonly<Record<string, readonly object[]>> = {
	'movie popularity.desc': [movieA, movieB, movieC, movieD],
	'movie vote_average.desc': [movieB, movieC, movieA, movieD],
	'movie primary_release_date.desc': [movieC, movieA, movieB, movieD],
	'tv popularity.desc': [seriesE, seriesF, seriesG],
	'tv vote_average.desc': [seriesG, seriesE, seriesF],
	'tv first_air_date.desc': [seriesE, seriesF, seriesG]
};

function setUp(): {
	catalog: CatalogClient;
	context: { fetch: typeof fetch; signal: AbortSignal };
	urls: URL[];
} {
	const { fetch, urls } = fakeFetch((url) => {
		switch (url.pathname) {
			case '/3/genre/movie/list':
				return jsonResponse(recordedFixture('genres-movie').body);
			case '/3/genre/tv/list':
				return jsonResponse(recordedFixture('genres-tv').body);
			case '/3/discover/movie':
			case '/3/discover/tv': {
				const kind = url.pathname.endsWith('movie') ? 'movie' : 'tv';
				const list = LISTS[`${kind} ${url.searchParams.get('sort_by') ?? ''}`] ?? [];
				return jsonResponse(listPage(list));
			}
			default:
				return jsonResponse({ status_code: 34 }, 404);
		}
	});
	const catalog = new CatalogClient({
		apiKey: v.parse(tmdbApiKeySchema, '0123456789abcdef0123456789abcdef'),
		timeZone: 'UTC',
		clock: fixedClock(`${TODAY}T12:00:00Z`),
		contentFilters: () => DEFAULT_CONTENT_FILTERS
	});
	return { catalog, context: { fetch, signal: new AbortController().signal }, urls };
}

/** The names of a page's titles, in order. */
async function names(
	catalog: CatalogClient,
	query: Parameters<CatalogClient['discover']>[0],
	context: { fetch: typeof fetch; signal: AbortSignal }
): Promise<string[] | undefined> {
	const result = await catalog.discover(query, context);
	return result.ok ? result.value.items.map((title) => title.name) : undefined;
}

describe('CatalogClient.discover, all titles', () => {
	it('merges movies and series by popularity, through the rules', async () => {
		const { catalog, context } = setUp();
		expect(await names(catalog, { kind: 'all', sort: 'popularity' }, context)).toEqual([
			'Movie A',
			'Series E',
			'Movie B',
			'Series G',
			'Movie D'
		]);
	});

	it('merges them by rating and by release date', async () => {
		const { catalog, context } = setUp();
		expect(await names(catalog, { kind: 'all', sort: 'rating' }, context)).toEqual([
			'Series G',
			'Movie B',
			'Series E',
			'Movie A',
			'Movie D'
		]);
		expect(await names(catalog, { kind: 'all', sort: 'releaseDate' }, context)).toEqual([
			'Series E',
			'Movie A',
			'Movie B',
			'Movie D',
			'Series G'
		]);
	});

	it("filters series by a movie genre's series pair", async () => {
		const { catalog, context, urls } = setUp();
		await catalog.discover({ kind: 'all', genre: genreId(28), sort: 'popularity' }, context);
		const genresAsked = (path: string): (string | null)[] =>
			urls.filter((url) => url.pathname === path).map((url) => url.searchParams.get('with_genres'));
		expect(genresAsked('/3/discover/movie')).toEqual(['28']);
		expect(genresAsked('/3/discover/tv')).toEqual(['10759']);
	});

	it('leaves out the kind that has neither the genre nor its pair', async () => {
		const { catalog, context, urls } = setUp();
		expect(
			await names(catalog, { kind: 'all', genre: genreId(27), sort: 'popularity' }, context)
		).toEqual(['Movie A', 'Movie B', 'Movie D']);
		expect(urls.some((url) => url.pathname === '/3/discover/tv')).toBe(false);
	});
});
