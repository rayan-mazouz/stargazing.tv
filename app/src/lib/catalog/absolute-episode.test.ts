/**
 * Tests of an episode's number across a series' numbered seasons.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { absoluteEpisodeNumber } from './absolute-episode.ts';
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

const season = (number: number) => v.parse(seasonNumberSchema, number);
const episode = (number: number) => v.parse(episodeNumberSchema, number);

describe('absoluteEpisodeNumber', () => {
	it('counts the episodes of the seasons before, then its own number', () => {
		// One Piece's first fourteen seasons on TMDB.
		const onePiece = seasons([61, 16, 14, 39, 13, 52, 33, 35, 73, 45, 26, 14, 101, 58, 62]);
		expect(absoluteEpisodeNumber(onePiece, season(15), episode(13))).toBe(593);
		expect(absoluteEpisodeNumber(onePiece, season(1), episode(1))).toBe(1);
		expect(absoluteEpisodeNumber(onePiece, season(2), episode(1))).toBe(62);
	});

	it('has none for a special, an episode 0, or a season after a missing one', () => {
		const series = seasons([10, 10]);
		expect(absoluteEpisodeNumber(series, season(0), episode(1))).toBeUndefined();
		expect(absoluteEpisodeNumber(series, season(2), episode(0))).toBeUndefined();
		expect(absoluteEpisodeNumber(seasons([10, 10], 2), season(3), episode(1))).toBeUndefined();
	});
});
