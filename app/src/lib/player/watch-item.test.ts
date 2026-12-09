/**
 * Tests of the player's watch items: the next episode within a season and across seasons, the
 * runtime, whether its title shows to the user browsing, and which medias are the same.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { tmdbId } from '#lib/catalog/fixtures/values.ts';
import { episodeNumberSchema, seasonNumberSchema } from '#lib/catalog/ids.ts';
import type { MovieDetails } from '#lib/catalog/movie-details.ts';
import type { Season } from '#lib/catalog/season.ts';
import type { SeasonSummary, SeriesDetails } from '#lib/catalog/series-details.ts';
import { episodeWatchItem, movieWatchItem, sameMedia, seasonAfter } from './watch-item.ts';

const seriesId = tmdbId(1396);
const seasonNumber = (value: number) => v.parse(seasonNumberSchema, value);
const episodeNumber = (value: number) => v.parse(episodeNumberSchema, value);

function seasonSummary(number: number): SeasonSummary {
	return {
		seasonNumber: seasonNumber(number),
		name: `Season ${String(number)}`,
		episodeCount: 3,
		browsable: true
	};
}

const series: SeriesDetails = {
	kind: 'tv',
	id: seriesId,
	name: 'Breaking Bad',
	overview: 'A chemistry teacher.',
	genres: [],
	cast: [],
	crew: [],
	recommendations: [],
	browsable: true,
	isAnime: false,
	creators: [],
	episodeRuntimeMinutes: 47,
	seasons: [seasonSummary(1), seasonSummary(2)],
	specials: seasonSummary(0)
};

/** Season `number` with episodes `numbers` (runtimes of 50 min, but the first's unknown). */
function season(number: number, numbers: readonly number[]): Season {
	return {
		seriesId,
		seasonNumber: seasonNumber(number),
		name: `Season ${String(number)}`,
		episodes: numbers.map((each, index) => ({
			seriesId,
			seasonNumber: seasonNumber(number),
			episodeNumber: episodeNumber(each),
			name: `Episode ${String(each)}`,
			runtimeMinutes: index === 0 ? undefined : 50,
			browsable: true
		}))
	};
}

/** `of` with episodes `numbers` unaired, as a room's season holds them. */
function withUnaired(of: Season, numbers: readonly number[]): Season {
	return {
		...of,
		episodes: of.episodes.map((entry) =>
			numbers.includes(entry.episodeNumber) ? { ...entry, browsable: false } : entry
		)
	};
}

describe('seasonAfter', () => {
	it('names the next numbered season, none after the last or the specials', () => {
		expect(seasonAfter(series, seasonNumber(1))).toBe(2);
		expect(seasonAfter(series, seasonNumber(2))).toBeUndefined();
		expect(seasonAfter(series, seasonNumber(0))).toBeUndefined();
	});

	it('skips a season the user couldn’t open, as a room’s series lists them', () => {
		const roomSeries: SeriesDetails = {
			...series,
			seasons: [seasonSummary(1), { ...seasonSummary(2), browsable: false }]
		};
		expect(seasonAfter(roomSeries, seasonNumber(1))).toBeUndefined();
	});
});

describe('movieWatchItem', () => {
	it('names its movie, and whether its page shows to the user browsing', () => {
		const movie: MovieDetails = {
			kind: 'movie',
			id: tmdbId(550),
			name: 'Fight Club',
			genres: [],
			cast: [],
			crew: [],
			recommendations: [],
			browsable: false,
			isAnime: false,
			directors: []
		};
		expect(movieWatchItem(movie).title).toEqual({
			kind: 'movie',
			id: 550,
			name: 'Fight Club',
			browsable: false
		});
		expect(movieWatchItem(movie).browsable).toBe(false);
		expect(movieWatchItem({ ...movie, browsable: true }).browsable).toBe(true);
	});
});

describe('episodeWatchItem', () => {
	it('names its series, and whether its page shows to the user browsing', () => {
		const hidden = { ...series, browsable: false };
		expect(episodeWatchItem(hidden, season(1, [1]), episodeNumber(1), undefined)?.title).toEqual({
			kind: 'tv',
			id: seriesId,
			name: 'Breaking Bad',
			browsable: false
		});
	});

	it('shows to the user browsing only when its series and the episode both do', () => {
		const hidden = { ...series, browsable: false };
		const withSecondHidden = (each: Season): Season => ({
			...each,
			episodes: each.episodes.map((entry) =>
				entry.episodeNumber === 2 ? { ...entry, browsable: false } : entry
			)
		});
		const browsable = (of: SeriesDetails, number: number) =>
			episodeWatchItem(of, withSecondHidden(season(1, [1, 2])), episodeNumber(number), undefined)
				?.browsable;
		expect(browsable(series, 1)).toBe(true);
		expect(browsable(series, 2)).toBe(false);
		expect(browsable(hidden, 1)).toBe(false);
	});

	it('offers the next episode of the season, with the episode’s runtime', () => {
		const item = episodeWatchItem(series, season(1, [1, 2, 3]), episodeNumber(2), undefined);
		expect(item?.media).toEqual({ kind: 'episode', seriesId, season: 1, episode: 2 });
		expect(item?.runtime).toBe(3000);
		expect(item?.next?.episodeNumber).toBe(3);
		expect(item?.seasonEpisodes.map((episode) => episode.episodeNumber)).toEqual([1, 2, 3]);
	});

	it('falls back on the series’ usual runtime', () => {
		const item = episodeWatchItem(series, season(1, [1, 2, 3]), episodeNumber(1), undefined);
		expect(item?.runtime).toBe(2820);
	});

	it('leads from a season’s last episode to the next season’s first', () => {
		const item = episodeWatchItem(
			series,
			season(1, [1, 2, 3]),
			episodeNumber(3),
			season(2, [1, 2])
		);
		expect([item?.next?.seasonNumber, item?.next?.episodeNumber]).toEqual([2, 1]);
	});

	it('lists and offers next only what the user could open, in a room’s season', () => {
		// Episode 2 plays; episode 3 hasn't aired, which only the room could load.
		const item = episodeWatchItem(
			series,
			withUnaired(season(1, [1, 2, 3]), [3]),
			episodeNumber(2),
			undefined
		);
		expect(item?.seasonEpisodes.map((episode) => episode.episodeNumber)).toEqual([1, 2]);
		expect(item?.next).toBeUndefined();
	});

	it('lists the room’s own episode the user couldn’t open, never offering it next', () => {
		// The room plays episode 2, unaired like episode 3; episode 1 has aired.
		const unaired = withUnaired(season(1, [1, 2, 3]), [2, 3]);
		const item = episodeWatchItem(series, unaired, episodeNumber(2), undefined);
		expect(item?.seasonEpisodes.map((episode) => episode.episodeNumber)).toEqual([1, 2]);
		expect(item?.next).toBeUndefined();
		// From episode 1, the next is past the unaired ones: none in this season, nor the next.
		const fromFirst = episodeWatchItem(
			series,
			unaired,
			episodeNumber(1),
			withUnaired(season(2, [1]), [1])
		);
		expect(fromFirst?.next).toBeUndefined();
	});

	it('lists only the room’s episode, and offers none next, of a series the user couldn’t open', () => {
		const hidden = { ...series, browsable: false };
		const item = episodeWatchItem(hidden, season(1, [1, 2, 3]), episodeNumber(2), undefined);
		expect(item?.seasonEpisodes.map((episode) => episode.episodeNumber)).toEqual([2]);
		expect(item?.next).toBeUndefined();
	});

	it('offers nothing after the last episode, and nothing for an episode not in the season', () => {
		expect(
			episodeWatchItem(series, season(2, [1, 2]), episodeNumber(2), undefined)?.next
		).toBeUndefined();
		expect(
			episodeWatchItem(series, season(2, [1, 2]), episodeNumber(9), undefined)
		).toBeUndefined();
	});
});

describe('sameMedia', () => {
	const movie = { kind: 'movie', id: tmdbId(27205) } as const;
	const episode = {
		kind: 'episode',
		seriesId,
		season: seasonNumber(1),
		episode: episodeNumber(2)
	} as const;

	it('compares the ids of the same kind only', () => {
		expect(sameMedia(movie, { kind: 'movie', id: tmdbId(27205) })).toBe(true);
		expect(sameMedia(movie, { kind: 'movie', id: tmdbId(1) })).toBe(false);
		expect(sameMedia(movie, episode)).toBe(false);
		expect(sameMedia(episode, { ...episode })).toBe(true);
		expect(sameMedia(episode, { ...episode, episode: episodeNumber(3) })).toBe(false);
	});
});
