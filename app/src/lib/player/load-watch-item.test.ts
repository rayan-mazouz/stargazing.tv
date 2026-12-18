/**
 * Tests of loading a watch item: a movie's, as the room's audience asks for it; an episode's, the
 * next season loaded only after a season's last episode; and a catalog failure, an episode the
 * season doesn't hold, or an unaired episode of the room's series other than the room's own, is
 * the result.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { TitleAudience } from '#lib/catalog/content-rules.ts';
import { tmdbId } from '#lib/catalog/fixtures/values.ts';
import { episodeNumberSchema, seasonNumberSchema, type SeasonNumber } from '#lib/catalog/ids.ts';
import type { MovieDetails } from '#lib/catalog/movie-details.ts';
import type { Season } from '#lib/catalog/season.ts';
import type { SeasonSummary, SeriesDetails } from '#lib/catalog/series-details.ts';
import { failure, success } from '#lib/result.ts';
import {
	loadEpisodeWatchItem,
	loadWatchItem,
	type EpisodeCatalog,
	type WatchAudience
} from './load-watch-item.ts';

const seriesId = tmdbId(1396);
const seasonNumber = (value: number) => v.parse(seasonNumberSchema, value);
const episodeNumber = (value: number) => v.parse(episodeNumberSchema, value);

function seasonSummary(number: number): SeasonSummary {
	return {
		seasonNumber: seasonNumber(number),
		name: `Season ${String(number)}`,
		episodeCount: 2,
		browsable: true
	};
}

const series: SeriesDetails = {
	kind: 'tv',
	id: seriesId,
	name: 'Breaking Bad',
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
	seasons: [seasonSummary(1), seasonSummary(2)]
};

/** Season `number`, its episodes 1 and 2 aired; for a room, also its episode 3, unaired. */
function season(number: number, audience: TitleAudience = 'browsing'): Season {
	const numbers = audience === 'room' ? [1, 2, 3] : [1, 2];
	return {
		seriesId,
		seasonNumber: seasonNumber(number),
		name: `Season ${String(number)}`,
		firstEpisodeNumber: episodeNumber(1),
		episodes: numbers.map((each) => ({
			seriesId,
			seasonNumber: seasonNumber(number),
			episodeNumber: episodeNumber(each),
			name: `Episode ${String(each)}`,
			aired: each <= 2,
			browsable: each <= 2
		}))
	};
}

/** A catalog with seasons 1 and 2, recording the seasons asked for, and for whom. */
function fakeCatalog(seriesResult: CatalogResult<SeriesDetails> = success(series)) {
	const seasonsAsked: SeasonNumber[] = [];
	const audiences: TitleAudience[] = [];
	const catalog: EpisodeCatalog = {
		series: () => Promise.resolve(seriesResult),
		season: (_id, number, _context, audience) => {
			seasonsAsked.push(number);
			audiences.push(audience ?? 'browsing');
			return Promise.resolve(
				number <= 2 ? success(season(number, audience)) : failure({ kind: 'notFound' })
			);
		}
	};
	return { catalog, seasonsAsked, audiences };
}

const context = { fetch, signal: new AbortController().signal };

const movie: MovieDetails = {
	kind: 'movie',
	id: tmdbId(550),
	name: 'Fight Club',
	originCountries: [],
	genres: [],
	cast: [],
	crew: [],
	recommendations: [],
	adult: false,
	softcore: false,
	isAnime: false,
	directors: [],
	runtimeMinutes: 139
};

describe('loadWatchItem', () => {
	it("loads a movie's watch item for the audience asked", async () => {
		const audiences: TitleAudience[] = [];
		const { catalog: episodes } = fakeCatalog();
		const catalog = {
			...episodes,
			movie: (_id: unknown, _context: unknown, audience: TitleAudience = 'browsing') => {
				audiences.push(audience);
				return Promise.resolve(success(movie));
			}
		};
		const result = await loadWatchItem(catalog, { kind: 'movie', id: movie.id }, context, 'room');
		expect(result.ok && [result.value.media, result.value.runtime]).toEqual([
			{ kind: 'movie', id: 550 },
			8340
		]);
		expect(audiences).toEqual(['room']);
	});

	it("loads an episode's watch item, or fails as the catalog does", async () => {
		const { catalog: episodes } = fakeCatalog();
		const catalog = {
			...episodes,
			movie: () => Promise.resolve(failure({ kind: 'notFound' as const }))
		};
		const media = {
			kind: 'episode',
			seriesId,
			season: seasonNumber(1),
			episode: episodeNumber(1)
		} as const;
		const result = await loadWatchItem(catalog, media, context);
		expect(result.ok && result.value.media).toEqual(media);
		expect(await loadWatchItem(catalog, { kind: 'movie', id: movie.id }, context)).toEqual(
			failure({ kind: 'notFound' })
		);
	});
});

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

	it("loads an unaired episode for the room only when it is the room's own", async () => {
		const { catalog, audiences } = fakeCatalog();
		const load = (episode: number, audience: WatchAudience) =>
			loadEpisodeWatchItem(
				catalog,
				seriesId,
				seasonNumber(1),
				episodeNumber(episode),
				context,
				audience
			);
		const own = await load(3, 'room');
		expect(own.ok && own.value.media).toEqual({
			kind: 'episode',
			seriesId: 1396,
			season: 1,
			episode: 3
		});
		expect(await load(3, 'roomSeries')).toEqual(failure({ kind: 'notFound' }));
		expect(await load(3, 'browsing')).toEqual(failure({ kind: 'notFound' }));
		// Another aired episode of the room's series loads its season for the room all the same.
		const aired = await load(2, 'roomSeries');
		expect(aired.ok && aired.value.seasonEpisodes.map((each) => each.episodeNumber)).toEqual([
			1, 2
		]);
		// The room's season ends with episode 3, after which season 2 loads too.
		expect(audiences).toEqual(['room', 'room', 'room', 'room', 'browsing', 'room']);
	});
});
