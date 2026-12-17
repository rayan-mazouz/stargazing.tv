/**
 * Tests of the titles recommendations start from: recent viewing merged from the history and
 * "continue watching", the weights by recency and by how much was watched, the cap, the
 * watchlist after it, and the titles left out.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { TitleKey } from '#lib/catalog/ids.ts';
import { continueWatching, placesByTitle } from '#lib/library/continue-watching.ts';
import { episode, movie, progress, title } from '#lib/library/fixtures/entries.ts';
import type { ProgressEntry } from '#lib/library/watch-progress.ts';
import {
	engagement,
	excludedTitles,
	recentlyViewed,
	recommendationSources,
	type SourceLibrary
} from './recommendation-sources.ts';

/** The library of `progress` and `watchlist`, with "continue watching" made from the progress. */
function library(
	progressEntries: readonly ProgressEntry[],
	watchlist: readonly TitleKey[] = []
): SourceLibrary {
	return {
		progress: progressEntries,
		continueWatching: continueWatching(placesByTitle(progressEntries)),
		watchlist
	};
}

/** The time `hour` o'clock on 6 December 2026. */
function hour(hour: number): string {
	return `2026-12-06T${String(hour).padStart(2, '0')}:00:00.000Z`;
}

describe('recentlyViewed', () => {
	it('merges watched and started titles by their latest moment, each once', () => {
		const { progress: entries, continueWatching: picks } = library([
			progress(movie(1), { watched: true, changedAt: hour(10) }),
			progress(episode(2, 1, 1), { watched: true, changedAt: hour(9) }),
			progress(episode(2, 1, 2), { position: 600, changedAt: hour(11) }),
			progress(movie(3), { position: 300, changedAt: hour(8) }),
			progress(movie(4), { watched: true, changedAt: hour(12) })
		]);
		expect(recentlyViewed(entries, picks)).toEqual([
			title('movie', 4),
			title('tv', 2),
			title('movie', 1),
			title('movie', 3)
		]);
	});

	it('leaves out a title neither watched nor in "continue watching"', () => {
		const { progress: entries, continueWatching: picks } = library([
			progress(movie(1), { position: 300, removedFromContinueWatching: true }),
			progress(movie(2), { position: 0 })
		]);
		expect(recentlyViewed(entries, picks)).toEqual([]);
	});
});

describe('engagement', () => {
	it('counts a started title half, a watched movie fully', () => {
		expect(engagement(title('movie', 1), 0)).toBe(0.5);
		expect(engagement(title('movie', 1), 1)).toBe(1);
	});

	it('counts a series more with each watched episode, fully from the fourth', () => {
		expect(engagement(title('tv', 1), 0)).toBe(0.5);
		expect(engagement(title('tv', 1), 1)).toBe(0.625);
		expect(engagement(title('tv', 1), 2)).toBe(0.75);
		expect(engagement(title('tv', 1), 4)).toBe(1);
		expect(engagement(title('tv', 1), 9)).toBe(1);
	});
});

describe('recommendationSources', () => {
	it('has none for an empty library', () => {
		expect(recommendationSources(library([]))).toEqual([]);
	});

	it('takes the twelve heaviest viewed titles, each weighing 0.95 times the one before', () => {
		const entries = Array.from({ length: 14 }, (_, index) =>
			progress(movie(index + 1), { watched: true, changedAt: hour(index + 1) })
		);
		const sources = recommendationSources(library(entries));
		expect(sources.map((source) => [source.title.id, source.viewed])).toEqual(
			[14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((id) => [id, true])
		);
		const expectedWeights = [
			1, 0.95, 0.9025, 0.857375, 0.81450625, 0.7737809375, 0.735091890625, 0.69833729609375,
			0.6634204312890625, 0.6302494097246094, 0.5987369392383789, 0.56880009227646
		];
		sources.forEach((source, index) => {
			expect(source.weight).toBeCloseTo(expectedWeights[index] ?? Number.NaN, 10);
		});
	});

	it('weighs how much of each title was watched', () => {
		// Movie 1, started at 12:00, ranks first: 1 × 0.5. Series 2, four episodes watched by
		// 11:00, ranks second: 0.95 × 1. Movie 3, watched at 8:00, ranks third: 0.9025 × 1.
		// Series 4, one episode watched at 7:00, ranks fourth: 0.857375 × 0.625 = 0.535859375.
		const entries = [
			progress(movie(1), { position: 600, changedAt: hour(12) }),
			...[1, 2, 3, 4].map((number) =>
				progress(episode(2, 1, number), { watched: true, changedAt: hour(7 + number) })
			),
			progress(movie(3), { watched: true, changedAt: hour(8) }),
			progress(episode(4, 1, 1), { watched: true, changedAt: hour(7) })
		];
		const sources = recommendationSources(library(entries));
		expect(sources.map((source) => [source.title.kind, source.title.id])).toEqual([
			['tv', 2],
			['movie', 3],
			['tv', 4],
			['movie', 1]
		]);
		const expectedWeights = [0.95, 0.9025, 0.535859375, 0.5];
		sources.forEach((source, index) => {
			expect(source.weight).toBeCloseTo(expectedWeights[index] ?? Number.NaN, 10);
		});
	});

	it('lets older titles watched through outweigh a recent one only started', () => {
		// Movie 1, started last, weighs 0.5; the twelfth of the watched movies before it, movie 2,
		// weighs 0.95¹² ≈ 0.54, so movie 1 is the one left out.
		const entries = [
			progress(movie(1), { position: 600, changedAt: hour(14) }),
			...Array.from({ length: 12 }, (_, index) =>
				progress(movie(index + 2), { watched: true, changedAt: hour(index + 2) })
			)
		];
		const sources = recommendationSources(library(entries));
		expect(sources.map((source) => source.title.id)).toEqual([
			13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2
		]);
	});

	it('adds watchlist titles that aren’t sources yet, at half the weight', () => {
		const sources = recommendationSources(
			library(
				[progress(movie(1), { watched: true, changedAt: hour(10) })],
				[title('tv', 20), title('movie', 1), title('movie', 21), title('tv', 22)]
			)
		);
		expect(sources.map((source) => [source.title.kind, source.title.id, source.viewed])).toEqual([
			['movie', 1, true],
			['tv', 20, false],
			['movie', 21, false],
			['tv', 22, false]
		]);
		const expectedWeights = [1, 0.5, 0.475, 0.45125];
		sources.forEach((source, index) => {
			expect(source.weight).toBeCloseTo(expectedWeights[index] ?? Number.NaN, 10);
		});
	});

	it('fills sixteen sources in all, the watchlist after twelve viewed titles', () => {
		const entries = Array.from({ length: 12 }, (_, index) =>
			progress(movie(index + 1), { watched: true, changedAt: hour(index + 1) })
		);
		const watchlist = [30, 31, 32, 33, 34, 35].map((id) => title('tv', id));
		const sources = recommendationSources(library(entries, watchlist));
		expect(sources).toHaveLength(16);
		expect(sources.slice(12).map((source) => source.title.id)).toEqual([30, 31, 32, 33]);
		const fewViewed = recommendationSources(library(entries.slice(0, 2), watchlist));
		expect(fewViewed.map((source) => source.title.id)).toEqual([2, 1, 30, 31, 32, 33, 34, 35]);
	});

	it('starts from the watchlist alone when nothing was viewed', () => {
		const sources = recommendationSources(library([], [title('movie', 5)]));
		expect(sources).toEqual([{ title: title('movie', 5), weight: 0.5, viewed: false }]);
	});
});

describe('excludedTitles', () => {
	it('leaves out the history, "continue watching" and the watchlist', () => {
		const entries = [
			progress(movie(1), { watched: true }),
			progress(episode(2, 1, 1), { position: 600 }),
			progress(movie(4), { position: 0 })
		];
		const { continueWatching: picks } = library(entries);
		const excluded = excludedTitles({
			history: [title('movie', 1)],
			continueWatching: picks,
			watchlist: [title('tv', 3)]
		});
		expect([...excluded].toSorted()).toEqual(['movie:1', 'tv:2', 'tv:3']);
	});
});
