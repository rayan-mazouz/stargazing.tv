/**
 * Tests of the player's watch items: the next episode within a season and across seasons, the
 * runtime, whether its title shows to the user browsing, and which medias are the same.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { date, rulesOn, tmdbId } from '#lib/catalog/fixtures/values.ts';
import { episodeNumberSchema, seasonNumberSchema } from '#lib/catalog/ids.ts';
import type { MovieDetails } from '#lib/catalog/movie-details.ts';
import type { Season } from '#lib/catalog/season.ts';
import type { SeasonSummary, SeriesDetails } from '#lib/catalog/series-details.ts';
import {
	episodeWatchItem,
	movieWatchItem,
	sameMedia,
	seasonAfter,
	titleBrowsable,
	watchItemBrowsable
} from './watch-item.ts';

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
	firstAirDate: date('2008-01-20'),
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
		firstEpisodeNumber: numbers[0] === undefined ? undefined : episodeNumber(numbers[0]),
		episodes: numbers.map((each, index) => ({
			seriesId,
			seasonNumber: seasonNumber(number),
			episodeNumber: episodeNumber(each),
			name: `Episode ${String(each)}`,
			runtimeMinutes: index === 0 ? undefined : 50,
			aired: true,
			browsable: true
		}))
	};
}

/** `of` with episodes `numbers` unaired, as a room's season holds them. */
function withUnaired(of: Season, numbers: readonly number[]): Season {
	return {
		...of,
		episodes: of.episodes.map((entry) =>
			numbers.includes(entry.episodeNumber) ? { ...entry, aired: false, browsable: false } : entry
		)
	};
}

/** `of` as a room's season loads with "Show specials" off: aired, but hidden while browsing. */
function hiddenWhileBrowsing(of: Season): Season {
	return { ...of, episodes: of.episodes.map((entry) => ({ ...entry, browsable: false })) };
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
	const movie: MovieDetails = {
		kind: 'movie',
		id: tmdbId(550),
		name: 'Fight Club',
		releaseDate: date('1999-10-15'),
		originCountries: [],
		genres: [],
		cast: [],
		crew: [],
		recommendations: [],
		adult: false,
		softcore: true,
		isAnime: false,
		directors: []
	};

	it('names its movie, with its date and flags', () => {
		expect(movieWatchItem(movie).title).toEqual({
			kind: 'movie',
			id: 550,
			name: 'Fight Club',
			releaseDate: '1999-10-15',
			adult: false,
			softcore: true
		});
	});

	it('shows to the user browsing as the rules are when asked, not as it loaded', () => {
		const item = movieWatchItem(movie);
		expect(watchItemBrowsable(item, rulesOn('1999-10-15'))).toBe(true);
		expect(watchItemBrowsable(item, rulesOn('1999-10-14'))).toBe(false);
		expect(watchItemBrowsable(item, rulesOn('1999-10-15', { showSoftcore: false }))).toBe(false);
		const adult = movieWatchItem({ ...movie, adult: true });
		expect(titleBrowsable(adult.title, rulesOn('1999-10-15'))).toBe(false);
		expect(titleBrowsable(adult.title, rulesOn('1999-10-15', { showAdult: true }))).toBe(true);
	});
});

describe('episodeWatchItem', () => {
	it('names its series, with its first air date and flags', () => {
		const adult = { ...series, adult: true };
		expect(episodeWatchItem(adult, season(1, [1]), episodeNumber(1), undefined)?.title).toEqual({
			kind: 'tv',
			id: seriesId,
			name: 'Breaking Bad',
			releaseDate: '2008-01-20',
			adult: true,
			softcore: false
		});
	});

	it('shows to the user browsing when its series and the episode both do, as the rules are now', () => {
		// Episode 1 aired on 2008-01-20, episode 2 on 2008-01-27; a special on 2008-01-20.
		const dated: Season = {
			...season(1, [1, 2]),
			episodes: season(1, [1, 2]).episodes.map((entry) => ({
				...entry,
				airDate: date(entry.episodeNumber === 1 ? '2008-01-20' : '2008-01-27')
			}))
		};
		const browsable = (number: number, day: string, of: SeriesDetails = series) => {
			const item = episodeWatchItem(of, dated, episodeNumber(number), undefined);
			return item !== undefined && watchItemBrowsable(item, rulesOn(day));
		};
		expect(browsable(1, '2008-01-20')).toBe(true);
		expect(browsable(2, '2008-01-20')).toBe(false);
		expect(browsable(2, '2008-01-27')).toBe(true);
		expect(browsable(1, '2008-01-20', { ...series, adult: true })).toBe(false);
		const special = episodeWatchItem(
			series,
			{
				...season(0, [1]),
				episodes: season(0, [1]).episodes.map((entry) => ({
					...entry,
					airDate: date('2008-01-20')
				}))
			},
			episodeNumber(1),
			undefined
		);
		if (special === undefined) throw new Error('expected the special');
		expect(watchItemBrowsable(special, rulesOn('2008-01-20'))).toBe(true);
		expect(watchItemBrowsable(special, rulesOn('2008-01-20', { showSpecials: false }))).toBe(false);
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

	it('lists and offers next only what has aired, in a room’s season', () => {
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

	it('lists and offers next the aired episodes of a room’s series its filters hide', () => {
		// An adult series, with "Show adult titles" off: the room plays episode 2 of season 1,
		// whose episode 3 hasn't aired; season 2's first has.
		const hidden = { ...series, adult: true, browsable: false };
		const item = episodeWatchItem(
			hidden,
			withUnaired(season(1, [1, 2, 3]), [3]),
			episodeNumber(2),
			undefined
		);
		expect(item?.seasonEpisodes.map((episode) => episode.episodeNumber)).toEqual([1, 2]);
		expect(item?.next).toBeUndefined();
		const last = episodeWatchItem(hidden, season(1, [1, 2]), episodeNumber(1), undefined);
		expect(last?.seasonEpisodes.map((episode) => episode.episodeNumber)).toEqual([1, 2]);
		expect(last?.next?.episodeNumber).toBe(2);
		const across = episodeWatchItem(
			hidden,
			season(1, [1, 2]),
			episodeNumber(2),
			withUnaired(season(2, [1, 2]), [2])
		);
		expect([across?.next?.seasonNumber, across?.next?.episodeNumber]).toEqual([2, 1]);
	});

	it('lists and offers next the aired specials of a room, with "Show specials" off', () => {
		// The room plays special 1; special 2 has aired, special 3 hasn't.
		const specials = withUnaired(hiddenWhileBrowsing(season(0, [1, 2, 3])), [3]);
		const item = episodeWatchItem(series, specials, episodeNumber(1), undefined);
		expect(item?.seasonEpisodes.map((episode) => episode.episodeNumber)).toEqual([1, 2]);
		expect([item?.next?.seasonNumber, item?.next?.episodeNumber]).toEqual([0, 2]);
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
