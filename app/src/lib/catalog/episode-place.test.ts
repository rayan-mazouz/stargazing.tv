/**
 * Tests of an episode's place among a series' numbered seasons.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { episodePlace } from './episode-place.ts';
import { episodeNumberSchema, seasonNumberSchema } from './ids.ts';

/** A series' list of seasons, each of `counts[n]` episodes, numbered from `first`. */
function seasons(counts: readonly number[], first = 1) {
	return {
		seasons: counts.map((episodeCount, index) => ({
			seasonNumber: v.parse(seasonNumberSchema, first + index),
			name: `Season ${String(first + index)}`,
			episodeCount,
			browsable: true
		}))
	};
}

const episode = (number: number) => v.parse(episodeNumberSchema, number);

/** Season `number`, whose first episode on TMDB (episode 0 left out) is numbered `first`. */
function season(number: number, first: number) {
	return { seasonNumber: v.parse(seasonNumberSchema, number), firstEpisodeNumber: episode(first) };
}

// One Piece's first fifteen seasons on TMDB, which numbers their episodes across seasons.
const onePiece = seasons([61, 16, 14, 39, 13, 52, 33, 35, 73, 45, 26, 14, 101, 58, 62]);

describe('episodePlace', () => {
	it('counts by place in a series TMDB numbers across seasons', () => {
		expect(episodePlace(onePiece, season(15, 581), episode(593))).toEqual({
			inSeason: 13,
			acrossSeasons: 593
		});
		expect(episodePlace(onePiece, season(2, 62), episode(62))).toEqual({
			inSeason: 1,
			acrossSeasons: 62
		});
	});

	it('counts by place in a series TMDB numbers season by season', () => {
		const series = seasons([10, 12]);
		expect(episodePlace(series, season(2, 1), episode(3))).toEqual({
			inSeason: 3,
			acrossSeasons: 13
		});
	});

	it('has no place for a special or an episode 0, nor across a missing season', () => {
		const series = seasons([10, 10]);
		expect(episodePlace(series, season(0, 1), episode(1))).toBeUndefined();
		expect(episodePlace(series, season(2, 1), episode(0))).toBeUndefined();
		expect(episodePlace(seasons([10, 10], 2), season(3, 1), episode(4))).toEqual({
			inSeason: 4,
			acrossSeasons: undefined
		});
	});
});
