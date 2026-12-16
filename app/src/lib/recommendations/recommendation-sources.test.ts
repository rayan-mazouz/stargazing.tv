/**
 * Tests of the titles recommendations start from: recent viewing merged from the history and
 * "continue watching", the weights, the watchlist after it, and the titles left out.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { TitleKey } from '#lib/catalog/ids.ts';
import { continueWatching, placesByTitle } from '#lib/library/continue-watching.ts';
import { episode, movie, progress, title } from '#lib/library/fixtures/entries.ts';
import type { ProgressEntry } from '#lib/library/watch-progress.ts';
import {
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

describe('recommendationSources', () => {
	it('has none for an empty library', () => {
		expect(recommendationSources(library([]))).toEqual([]);
	});

	it('takes the six most recent viewed titles, each weighing 0.85 times the one before', () => {
		const entries = [1, 2, 3, 4, 5, 6, 7].map((id) =>
			progress(movie(id), { watched: true, changedAt: hour(id) })
		);
		const sources = recommendationSources(library(entries));
		expect(sources.map((source) => [source.title.id, source.viewed])).toEqual([
			[7, true],
			[6, true],
			[5, true],
			[4, true],
			[3, true],
			[2, true]
		]);
		const expectedWeights = [1, 0.85, 0.7225, 0.614125, 0.52200625, 0.4437053125];
		sources.forEach((source, index) => {
			expect(source.weight).toBeCloseTo(expectedWeights[index] ?? Number.NaN, 10);
		});
	});

	it('adds up to three watchlist titles that aren’t sources yet, at half the weight', () => {
		const sources = recommendationSources(
			library(
				[progress(movie(1), { watched: true, changedAt: hour(10) })],
				[title('tv', 20), title('movie', 1), title('movie', 21), title('tv', 22), title('tv', 23)]
			)
		);
		expect(sources.map((source) => [source.title.kind, source.title.id, source.viewed])).toEqual([
			['movie', 1, true],
			['tv', 20, false],
			['movie', 21, false],
			['tv', 22, false]
		]);
		const expectedWeights = [1, 0.5, 0.425, 0.36125];
		sources.forEach((source, index) => {
			expect(source.weight).toBeCloseTo(expectedWeights[index] ?? Number.NaN, 10);
		});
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
