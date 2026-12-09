/**
 * Tests of loading an episode's watch item: the next season is loaded only after a season's last
 * episode, and a catalog failure, or an episode the season doesn't hold, is the result.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import { tmdbId } from '#lib/catalog/fixtures/values.ts';
import { episodeNumberSchema, seasonNumberSchema, type SeasonNumber } from '#lib/catalog/ids.ts';
import type { Season } from '#lib/catalog/season.ts';
import type { SeasonSummary, SeriesDetails } from '#lib/catalog/series-details.ts';
import { failure, success } from '#lib/result.ts';
import { loadEpisodeWatchItem, type EpisodeCatalog } from './load-episode.ts';

const seriesId = tmdbId(1396);
const seasonNumber = (value: number) => v.parse(seasonNumberSchema, value);
const episodeNumber = (value: number) => v.parse(episodeNumberSchema, value);

function seasonSummary(number: number): SeasonSummary {
	return { seasonNumber: seasonNumber(number), name: `Season ${String(number)}`, episodeCount: 2 };
}

const series: SeriesDetails = {
	kind: 'tv',
	id: seriesId,
	name: 'Breaking Bad',
	genres: [],
	cast: [],
	crew: [],
	recommendations: [],
	isAnime: false,
	creators: [],
	seasons: [seasonSummary(1), seasonSummary(2)]
};

function season(number: number): Season {
	return {
		seriesId,
		seasonNumber: seasonNumber(number),
		name: `Season ${String(number)}`,
		episodes: [1, 2].map((each) => ({
			seriesId,
			seasonNumber: seasonNumber(number),
			episodeNumber: episodeNumber(each),
			name: `Episode ${String(each)}`
		}))
	};
}

/** A catalog with seasons 1 and 2, recording the seasons asked for. */
function fakeCatalog(seriesResult: CatalogResult<SeriesDetails> = success(series)) {
	const seasonsAsked: SeasonNumber[] = [];
	const catalog: EpisodeCatalog = {
		series: () => Promise.resolve(seriesResult),
		season: (_id, number) => {
			seasonsAsked.push(number);
			return Promise.resolve(number <= 2 ? success(season(number)) : failure({ kind: 'notFound' }));
		}
	};
	return { catalog, seasonsAsked };
}

const context = { fetch, signal: new AbortController().signal };

describe('loadEpisodeWatchItem', () => {
	it('names the next episode within the season, loading no other season', async () => {
		const { catalog, seasonsAsked } = fakeCatalog();
		const result = await loadEpisodeWatchItem(
			catalog,
			seriesId,
			seasonNumber(1),
			episodeNumber(1),
			context
		);
		expect(result.ok && result.value.next?.episodeNumber).toBe(2);
		expect(seasonsAsked).toEqual([1]);
	});

	it('loads the next season after a season’s last episode', async () => {
		const { catalog, seasonsAsked } = fakeCatalog();
		const result = await loadEpisodeWatchItem(
			catalog,
			seriesId,
			seasonNumber(1),
			episodeNumber(2),
			context
		);
		expect(
			result.ok && [result.value.next?.seasonNumber, result.value.next?.episodeNumber]
		).toEqual([2, 1]);
		expect(seasonsAsked).toEqual([1, 2]);
	});

	it('fails as the catalog does, or with notFound for an episode the season lacks', async () => {
		const offline = fakeCatalog(failure({ kind: 'network' }));
		expect(
			await loadEpisodeWatchItem(
				offline.catalog,
				seriesId,
				seasonNumber(1),
				episodeNumber(1),
				context
			)
		).toEqual(failure({ kind: 'network' }));
		const { catalog } = fakeCatalog();
		expect(
			await loadEpisodeWatchItem(catalog, seriesId, seasonNumber(1), episodeNumber(9), context)
		).toEqual(failure({ kind: 'notFound' }));
	});
});
