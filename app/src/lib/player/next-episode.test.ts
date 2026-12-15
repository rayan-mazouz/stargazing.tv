/**
 * Tests of the next episode: when its card appears, which episode comes next, and what happens.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { episodeNumberSchema, seasonNumberSchema } from '#lib/catalog/ids.ts';
import { seconds } from '#lib/seconds.ts';
import {
	nextEpisode,
	nextEpisodeBehaviour,
	nextEpisodeCardStart,
	type EpisodeReference,
	type SeasonEpisodes
} from './next-episode.ts';

/** A season of episodes numbered from 1; `aired` lists which have aired. */
function season(number: number, aired: readonly boolean[]): SeasonEpisodes {
	return {
		seasonNumber: v.parse(seasonNumberSchema, number),
		episodes: aired.map((isAired, index) => ({
			episodeNumber: v.parse(episodeNumberSchema, index + 1),
			aired: isAired
		}))
	};
}

/** An episode reference. */
function at(seasonNumber: number, episodeNumber: number): EpisodeReference {
	return {
		season: v.parse(seasonNumberSchema, seasonNumber),
		episode: v.parse(episodeNumberSchema, episodeNumber)
	};
}

describe('nextEpisodeCardStart', () => {
	it('appears at the end credits, or 30 s before the end without them', () => {
		const outro = [
			{ start: seconds(1200), end: seconds(1230) },
			{ start: seconds(2700), end: undefined }
		];
		expect(nextEpisodeCardStart(seconds(2800), outro)).toBe(2700);
		expect(nextEpisodeCardStart(seconds(2800), [])).toBe(2770);
		expect(nextEpisodeCardStart(seconds(20), [])).toBe(0);
	});
	it('ignores an unknown credits (0/0) and falls back before the end', () => {
		expect(nextEpisodeCardStart(seconds(1440), [{ start: seconds(0), end: seconds(0) }])).toBe(
			seconds(1410)
		);
	});
});

describe('nextEpisode', () => {
	const seasons = [
		season(0, [true, true]),
		season(1, [true, true, true]),
		season(2, [false, true, true]),
		season(3, [false])
	];

	it('plays the next aired episode of the season', () => {
		expect(nextEpisode(at(1, 1), seasons)).toEqual(at(1, 2));
	});

	it('moves to the next season’s first aired episode, never to the specials', () => {
		expect(nextEpisode(at(1, 3), seasons)).toEqual(at(2, 2));
	});

	it('ends after the last aired episode', () => {
		expect(nextEpisode(at(2, 3), seasons)).toBeUndefined();
	});

	it('goes from a special to the next special only', () => {
		expect(nextEpisode(at(0, 1), seasons)).toEqual(at(0, 2));
		expect(nextEpisode(at(0, 2), seasons)).toBeUndefined();
	});
});

describe('nextEpisodeBehaviour', () => {
	it('follows the settings outside a room, and only offers in one', () => {
		expect(nextEpisodeBehaviour({ skipOutros: true, autoplay: true, inRoom: false })).toBe(
			'playNext'
		);
		expect(nextEpisodeBehaviour({ skipOutros: false, autoplay: true, inRoom: false })).toBe(
			'countdown'
		);
		expect(nextEpisodeBehaviour({ skipOutros: false, autoplay: false, inRoom: false })).toBe(
			'offer'
		);
		expect(nextEpisodeBehaviour({ skipOutros: true, autoplay: true, inRoom: true })).toBe('offer');
	});
});
