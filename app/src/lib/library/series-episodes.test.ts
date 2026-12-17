/**
 * Tests of loading every episode of a series to mark it: a few seasons at a time, none after the
 * signal aborts, and a failure other than a hidden season fails it.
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
import { seriesEpisodes } from './library-titles.ts';

const seriesId = tmdbId(9);
const seasonNumber = (value: number) => v.parse(seasonNumberSchema, value);

function seasonSummary(number: number): SeasonSummary {
	return {
		seasonNumber: seasonNumber(number),
		name: `Season ${String(number)}`,
		episodeCount: 1,
		browsable: true
	};
}

/** A series with seasons 1 to `count`, and specials. */
function seriesWith(count: number): SeriesDetails {
	return {
		kind: 'tv',
		id: seriesId,
		name: 'Series',
		originCountries: [],
		genres: [],
		cast: [],
		crew: [],
		recommendations: [],
		browsable: true,
		adult: false,
		softcore: false,
		isAnime: false,
		creators: [],
		seasons: Array.from({ length: count }, (_, index) => seasonSummary(index + 1)),
		specials: seasonSummary(0)
	};
}

function season(number: SeasonNumber): Season {
	return {
		seriesId,
		seasonNumber: number,
		name: `Season ${String(number)}`,
		firstEpisodeNumber: v.parse(episodeNumberSchema, 1),
		episodes: [
			{
				seriesId,
				seasonNumber: number,
				episodeNumber: v.parse(episodeNumberSchema, 1),
				name: 'Episode 1',
				aired: true,
				browsable: true
			}
		]
	};
}

/**
 * A catalog whose season requests wait until the test answers them all (`answer`), giving each
 * season, or `failure` for the season numbered `failing`.
 */
function fakeCatalog(failing?: number) {
	const asked: SeasonNumber[] = [];
	let waiting: (() => void)[] = [];
	const catalog = {
		season: (_id: unknown, number: SeasonNumber): Promise<CatalogResult<Season>> => {
			asked.push(number);
			return new Promise((resolve) => {
				waiting.push(() => {
					resolve(number === failing ? failure({ kind: 'network' }) : success(season(number)));
				});
			});
		}
	};
	return {
		catalog,
		asked,
		/** Answers every request in flight. */
		answer: async () => {
			const answers = waiting;
			waiting = [];
			for (const each of answers) each();
			await new Promise((resolve) => setTimeout(resolve, 0));
		}
	};
}

describe('seriesEpisodes', () => {
	it('loads four seasons at a time, the specials last', async () => {
		const { catalog, asked, answer } = fakeCatalog();
		const context = { fetch, signal: new AbortController().signal };
		const loading = seriesEpisodes(catalog, seriesWith(9), context);
		expect(asked).toEqual([1, 2, 3, 4]);
		await answer();
		expect(asked).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		await answer();
		expect(asked).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 0]);
		await answer();
		const episodes = await loading;
		expect(
			episodes.ok && episodes.value.map((each) => each.kind === 'episode' && each.season)
		).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 0]);
	});

	it('loads no more seasons once its signal aborts', async () => {
		const { catalog, asked, answer } = fakeCatalog();
		const controller = new AbortController();
		const loading = seriesEpisodes(catalog, seriesWith(9), { fetch, signal: controller.signal });
		controller.abort();
		await answer();
		expect(await loading).toEqual(failure({ kind: 'aborted' }));
		expect(asked).toEqual([1, 2, 3, 4]);
	});

	it('stops at a season that fails', async () => {
		const { catalog, asked, answer } = fakeCatalog(2);
		const loading = seriesEpisodes(catalog, seriesWith(9), {
			fetch,
			signal: new AbortController().signal
		});
		await answer();
		expect(await loading).toEqual(failure({ kind: 'network' }));
		expect(asked).toEqual([1, 2, 3, 4]);
	});
});
