/**
 * Tests of the recommendation lists' titles: scores from several sources sharing candidates, the
 * genre affinity, the order of ties, the titles left out, the cap, and "Because you watched".
 * @module
 */

import { describe, expect, it } from 'vitest';
import { date, genreId, tmdbId } from '#lib/catalog/fixtures/values.ts';
import type { TitleKind } from '#lib/catalog/ids.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import {
	becauseYouWatched,
	MAXIMUM_TOP_PICKS,
	topPicks,
	type LoadedSource
} from './recommended-titles.ts';

/** The title `id` of `kind`, in the genres `genres`, rated `rating` when given. */
function summary(
	kind: TitleKind,
	id: number,
	genres: readonly number[] = [],
	rating?: number
): TitleSummary {
	return {
		kind,
		id: tmdbId(id),
		name: `Title ${String(id)}`,
		releaseDate: date('2020-01-01'),
		rating: rating === undefined ? undefined : { average: rating, voteCount: 100 },
		genreIds: genres.map(genreId)
	};
}

function source(
	weight: number,
	recommendations: readonly TitleSummary[],
	genres: readonly number[] = []
): LoadedSource {
	return { weight, genreIds: genres.map(genreId), recommendations };
}

function ids(titles: readonly TitleSummary[]): readonly string[] {
	return titles.map((title) => `${title.kind}:${String(title.id)}`);
}

const none: ReadonlySet<string> = new Set();

describe('topPicks', () => {
	it('has nothing without sources', () => {
		expect(topPicks([], none)).toEqual([]);
	});

	it('adds up what several sources give a title, by its place in each', () => {
		// A gives X 1, Y 0.75, Z 0.5; B gives Z 0.5 and W 1/3: X 1, Z 1, Y 0.75, W 1/3. X and Z
		// tie, and Z's higher rating puts it first.
		const x = summary('movie', 1, [], 7);
		const y = summary('movie', 2, [], 9);
		const z = summary('tv', 3, [], 8);
		const w = summary('tv', 4, [], 9.5);
		const picks = topPicks([source(1, [x, y, z]), source(0.5, [z, w])], none);
		expect(ids(picks)).toEqual(['tv:3', 'movie:1', 'movie:2', 'tv:4']);
	});

	it('breaks a tie of score and rating by the first one listed', () => {
		const x = summary('movie', 1, [], 7);
		const y = summary('movie', 2, [], 7);
		const picks = topPicks([source(1, [x]), source(1, [y])], none);
		expect(ids(picks)).toEqual(['movie:1', 'movie:2']);
		const unrated = topPicks([source(1, [summary('tv', 5)]), source(1, [summary('tv', 6)])], none);
		expect(ids(unrated)).toEqual(['tv:5', 'tv:6']);
	});

	it('raises titles in the genres the user watches', () => {
		// The profile: genre 10 weighs 2, the highest, genre 20 nothing. Each candidate scores 1
		// before genres: Q (genre 10) × 1.5, R (genres 10 and 30) × 1.25, P (genre 20) × 1.
		const p = summary('movie', 1, [20], 9);
		const q = summary('movie', 2, [10], 6);
		const r = summary('movie', 3, [10, 30], 6);
		const picks = topPicks([source(1, [p], [10]), source(1, [q], [10]), source(1, [r])], none);
		expect(ids(picks)).toEqual(['movie:2', 'movie:3', 'movie:1']);
	});

	it('leaves the genres out when the sources have none', () => {
		// Without a profile, the scores alone: P 1 from the first source, Q 0.5 from the second.
		const p = summary('movie', 1, [20]);
		const q = summary('movie', 2, [10]);
		expect(ids(topPicks([source(1, [p]), source(0.5, [q])], none))).toEqual(['movie:1', 'movie:2']);
	});

	it('leaves out the excluded titles', () => {
		const picks = topPicks(
			[source(1, [summary('movie', 1), summary('tv', 1), summary('movie', 2)])],
			new Set(['movie:1', 'movie:2'])
		);
		expect(ids(picks)).toEqual(['tv:1']);
	});

	it(`offers at most ${String(MAXIMUM_TOP_PICKS)} titles, the best first`, () => {
		const titles = Array.from({ length: 50 }, (_, index) => summary('movie', index + 1));
		const picks = topPicks([source(1, titles)], none);
		expect(picks).toHaveLength(40);
		expect(picks[0]?.id).toBe(1);
		expect(picks[39]?.id).toBe(40);
	});
});

describe('becauseYouWatched', () => {
	it('keeps the recommendations in their order, without the excluded titles', () => {
		const titles = [1, 2, 3, 4, 5].map((id) => summary('movie', id));
		expect(ids(becauseYouWatched(titles, new Set(['movie:2'])))).toEqual([
			'movie:1',
			'movie:3',
			'movie:4',
			'movie:5'
		]);
	});

	it('offers nothing when fewer than four remain', () => {
		const titles = [1, 2, 3, 4].map((id) => summary('movie', id));
		expect(becauseYouWatched(titles, new Set(['movie:2']))).toEqual([]);
	});
});
