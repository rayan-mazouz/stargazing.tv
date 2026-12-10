/**
 * Records the catalog's test fixtures from TMDB's live API: one response per kind of request the
 * catalog client makes, built by the client's own request functions so the fixtures match what
 * it asks for. Each fixture is written to `src/lib/catalog/fixtures/recorded/` with the request
 * and the day it was recorded, which the tests use as "today". Run by hand with
 * `just record-fixtures` when TMDB's responses change; the files are committed, and the tests
 * never call TMDB.
 * @module
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import * as v from 'valibot';
import { loadEnv } from 'vite';
import { systemClock } from '#lib/clock.ts';
import { today } from '#lib/catalog/calendar-date.ts';
import { collectionRequest } from '#lib/catalog/collection.ts';
import { tmdbIdSchema, seasonNumberSchema } from '#lib/catalog/ids.ts';
import { movieDetailsRequest } from '#lib/catalog/movie-details.ts';
import { personRequest } from '#lib/catalog/person.ts';
import { searchRequest } from '#lib/catalog/search.ts';
import { seasonRequest } from '#lib/catalog/season.ts';
import { seriesDetailsRequest } from '#lib/catalog/series-details.ts';
import { discoverRequest, trendingRequest } from '#lib/catalog/title-lists.ts';
import { tmdbUrl, type TmdbRequest } from '#lib/catalog/tmdb-request.ts';
import { tmdbApiKeySchema } from '#lib/configuration/public-configuration.ts';

const appDirectory = new URL('../', import.meta.url);
const outputDirectory = new URL('src/lib/catalog/fixtures/recorded/', appDirectory);

const tmdbApiKey = v.parse(
	tmdbApiKeySchema,
	loadEnv('development', appDirectory.pathname, 'PUBLIC_')['PUBLIC_TMDB_API_KEY']
);
const recordedOn = today(systemClock, 'UTC');

const spiritedAway = v.parse(tmdbIdSchema, 129);
const cyberpunkEdgerunners = v.parse(tmdbIdSchema, 105248);
const denisVilleneuve = v.parse(tmdbIdSchema, 137427);
const duneCollection = v.parse(tmdbIdSchema, 726871);

/** Each fixture's file name and the request it records. */
const FIXTURES: readonly (readonly [string, TmdbRequest])[] = [
	['genres-movie', { path: '/genre/movie/list' }],
	['genres-tv', { path: '/genre/tv/list' }],
	['trending-movie', trendingRequest('movie', 1)],
	['trending-tv', trendingRequest('tv', 1)],
	[
		'discover-anime-tv',
		discoverRequest(
			{ kind: 'tv', anime: true, sort: 'popularity' },
			{ today: recordedOn, includeAdult: false },
			1
		)
	],
	['search-dune', searchRequest('dune', false, 1)],
	['movie-spirited-away', movieDetailsRequest(spiritedAway)],
	['series-cyberpunk-edgerunners', seriesDetailsRequest(cyberpunkEdgerunners)],
	[
		'season-cyberpunk-edgerunners-1',
		seasonRequest(cyberpunkEdgerunners, v.parse(seasonNumberSchema, 1))
	],
	['person-denis-villeneuve', personRequest(denisVilleneuve)],
	['collection-dune', collectionRequest(duneCollection)]
];

mkdirSync(outputDirectory, { recursive: true });
for (const [name, request] of FIXTURES) {
	const response = await fetch(tmdbUrl(request, tmdbApiKey));
	if (!response.ok) throw new Error(`${name}: TMDB answered ${String(response.status)}`);
	const body: unknown = await response.json();
	const fixture = { recordedOn, request, body };
	writeFileSync(
		new URL(`${name}.json`, outputDirectory),
		`${JSON.stringify(fixture, null, '\t')}\n`
	);
	process.stdout.write(`recorded ${name}\n`);
}
