/**
 * Tests of the library's titles as lists show them, through the catalog client serving the
 * recorded fixtures: hidden titles drop out, a series names the episode it goes on with (or
 * drops out without one), and a failure other than a hidden title fails the page.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { CatalogClient } from '#lib/catalog/catalog-client.ts';
import { DEFAULT_CONTENT_FILTERS } from '#lib/catalog/content-rules.ts';
import { fakeFetch, jsonResponse, tmdbFixtureFetch } from '#lib/catalog/fixtures/fake-fetch.ts';
import { recordedFixture } from '#lib/catalog/fixtures/recorded-fixtures.ts';
import { fixedClock } from '#lib/clock.ts';
import { tmdbApiKeySchema } from '#lib/configuration/public-configuration.ts';
import { pickOf } from './continue-watching.ts';
import { episode, movie, progress, title } from './fixtures/entries.ts';
import { continueWatchingTitles, libraryTitles } from './library-titles.ts';
import type { EpisodeReference } from '#lib/player/next-episode.ts';

const fixtures = [
	recordedFixture('movie-spirited-away'),
	recordedFixture('series-cyberpunk-edgerunners'),
	recordedFixture('season-cyberpunk-edgerunners-1')
];
const recordedOn = fixtures[0]?.recordedOn ?? '';

function setUp(fetchFunction: typeof fetch = tmdbFixtureFetch(fixtures).fetch) {
	const catalog = new CatalogClient({
		apiKey: v.parse(tmdbApiKeySchema, '0123456789abcdef0123456789abcdef'),
		timeZone: 'UTC',
		clock: fixedClock(`${recordedOn}T12:00:00Z`),
		contentFilters: () => DEFAULT_CONTENT_FILTERS
	});
	return { catalog, context: { fetch: fetchFunction, signal: new AbortController().signal } };
}

/** The pick of a title whose latest entry is `entry`. */
function pick(entry: Parameters<typeof pickOf>[0]) {
	const picked = pickOf(entry);
	if (picked === undefined) throw new Error('expected a pick');
	return picked;
}

describe('libraryTitles', () => {
	it('lists the titles the catalog shows, in their order, without the others', async () => {
		const { catalog, context } = setUp();
		const load = libraryTitles(catalog, [
			title('tv', 105248),
			title('movie', 1),
			title('movie', 129)
		]);
		const page = await load(context);
		expect(page.ok && page.value.items.map((item) => [item.kind, item.id, item.name])).toEqual([
			['tv', 105248, 'Cyberpunk: Edgerunners'],
			['movie', 129, 'Spirited Away']
		]);
		expect(page.ok && page.value.next).toBeUndefined();
	});

	it('fails the page when the catalog can’t be reached', async () => {
		const { catalog, context } = setUp(fakeFetch(() => jsonResponse({}, 401)).fetch);
		const page = await libraryTitles(catalog, [title('movie', 129)])(context);
		expect(page.ok).toBe(false);
	});
});

describe('continueWatchingTitles', () => {
	it('names the episode each series goes on with, and drops a series with none', async () => {
		const { catalog, context } = setUp();
		const episodes = new Map<string, EpisodeReference>();
		const load = continueWatchingTitles(
			catalog,
			[
				pick(progress(movie(129), { position: 600 })),
				pick(progress(episode(105248, 1, 3), { watched: true }))
			],
			episodes
		);
		const page = await load(context);
		expect(page.ok && page.value.items.map((item) => item.id)).toEqual([129, 105248]);
		expect(episodes).toEqual(new Map([['tv:105248', { season: 1, episode: 4 }]]));

		// After the season's last episode, the next season isn't recorded: nothing to go on with.
		const afterLast = continueWatchingTitles(
			catalog,
			[pick(progress(episode(105248, 1, 10), { watched: true }))],
			new Map()
		);
		const empty = await afterLast(context);
		expect(empty.ok && empty.value.items).toEqual([]);
	});

	it('resumes a started episode as it is', async () => {
		const { catalog, context } = setUp();
		const episodes = new Map<string, EpisodeReference>();
		await continueWatchingTitles(
			catalog,
			[pick(progress(episode(105248, 1, 2), { position: 300 }))],
			episodes
		)(context);
		expect(episodes.get('tv:105248')).toEqual({ season: 1, episode: 2 });
	});
});
