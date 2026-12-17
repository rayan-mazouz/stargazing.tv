/**
 * Tests of the recommendation lists' titles: tastes, scores from several sources sharing
 * candidates, the split by kind, the genre affinity, the order of ties, the interleaving across
 * tastes, the titles left out, the cap, and "Because you watched" and its sources.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { date, genreId, tmdbId } from '#lib/catalog/fixtures/values.ts';
import type { TitleKind } from '#lib/catalog/ids.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import {
	becauseSources,
	becauseYouWatched,
	MAXIMUM_TOP_PICKS,
	tasteOf,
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

/** What a source holds besides its weight and recommendations. */
interface SourceFields {
	readonly genres?: readonly number[];
	readonly taste?: string;
	readonly name?: string;
	readonly viewed?: boolean;
}

/** A viewed source of the taste `taste`, without genres, unless `fields` say. */
function source(
	weight: number,
	recommendations: readonly TitleSummary[],
	fields: SourceFields = {}
): LoadedSource {
	return {
		name: fields.name ?? 'Source',
		weight,
		viewed: fields.viewed ?? true,
		taste: fields.taste ?? 'taste',
		genreIds: (fields.genres ?? []).map(genreId),
		recommendations
	};
}

function ids(titles: readonly TitleSummary[]): readonly string[] {
	return titles.map((title) => `${title.kind}:${String(title.id)}`);
}

/** The movies `ids`, without genres or rating. */
function movies(...movieIds: readonly number[]): readonly TitleSummary[] {
	return movieIds.map((id) => summary('movie', id));
}

const none: ReadonlySet<string> = new Set();

describe('tasteOf', () => {
	it('names anime by kind alone, other titles by kind, original language and main genre', () => {
		expect(tasteOf({ kind: 'tv', isAnime: true, originalLanguage: 'ja', genreIds: [] })).toBe(
			'tv:anime'
		);
		expect(
			tasteOf({
				kind: 'tv',
				isAnime: false,
				originalLanguage: 'ko',
				genreIds: [genreId(18), genreId(35)]
			})
		).toBe('tv:ko:18');
		expect(tasteOf({ kind: 'movie', isAnime: false, genreIds: [] })).toBe('movie::');
	});
});

describe('topPicks', () => {
	it('has nothing without sources', () => {
		expect(topPicks([], none, 'movie')).toEqual([]);
	});

	it('adds up what several sources give a title, by its place in each', () => {
		// A gives X 1, Y 0.75, Z 0.5; B gives Z 0.5 and W 1/3: X 1, Z 1, Y 0.75, W 1/3. X and Z
		// tie, and Z's higher rating puts it first.
		const x = summary('movie', 1, [], 7);
		const y = summary('movie', 2, [], 9);
		const z = summary('movie', 3, [], 8);
		const w = summary('movie', 4, [], 9.5);
		const picks = topPicks([source(1, [x, y, z]), source(0.5, [z, w])], none, 'movie');
		expect(ids(picks)).toEqual(['movie:3', 'movie:1', 'movie:2', 'movie:4']);
	});

	it('offers the titles of one kind', () => {
		const recommendations = [
			summary('movie', 1),
			summary('tv', 1),
			summary('tv', 2),
			summary('movie', 2)
		];
		expect(ids(topPicks([source(1, recommendations)], none, 'movie'))).toEqual([
			'movie:1',
			'movie:2'
		]);
		expect(ids(topPicks([source(1, recommendations)], none, 'tv'))).toEqual(['tv:1', 'tv:2']);
	});

	it('breaks a tie of score and rating by the first one listed', () => {
		const x = summary('movie', 1, [], 7);
		const y = summary('movie', 2, [], 7);
		const picks = topPicks([source(1, [x]), source(1, [y])], none, 'movie');
		expect(ids(picks)).toEqual(['movie:1', 'movie:2']);
		const unrated = topPicks(
			[source(1, [summary('tv', 5)]), source(1, [summary('tv', 6)])],
			none,
			'tv'
		);
		expect(ids(unrated)).toEqual(['tv:5', 'tv:6']);
	});

	it('raises titles in the genres the user watches', () => {
		// The profile: genre 10 weighs 2, the highest, genre 20 nothing. Each candidate scores 1
		// before genres: Q (genre 10) × 1.5, R (genres 10 and 30) × 1.25, P (genre 20) × 1.
		const p = summary('movie', 1, [20], 9);
		const q = summary('movie', 2, [10], 6);
		const r = summary('movie', 3, [10, 30], 6);
		const picks = topPicks(
			[source(1, [p], { genres: [10] }), source(1, [q], { genres: [10] }), source(1, [r])],
			none,
			'movie'
		);
		expect(ids(picks)).toEqual(['movie:2', 'movie:3', 'movie:1']);
	});

	it('leaves the genres out when the sources have none', () => {
		// Without a profile, the scores alone: P 1 from the first source, Q 0.5 from the second.
		const p = summary('movie', 1, [20]);
		const q = summary('movie', 2, [10]);
		expect(ids(topPicks([source(1, [p]), source(0.5, [q])], none, 'movie'))).toEqual([
			'movie:1',
			'movie:2'
		]);
	});

	it('interleaves the tastes in proportion to their weights', () => {
		// Taste A weighs 1, its titles score 1, 6/7, 5/7, 4/7, 3/7, 2/7; taste B weighs 0.5, its
		// titles score 0.5, 0.375, 0.25. Each place goes to the highest of A: 1, 1/3, 1/5, 1/7,
		// 1/9, 1/11… and B: 0.5, 1/6, 1/10, by places taken: A, B, A, A, B, A, A, B, then A.
		const picks = topPicks(
			[
				source(1, movies(1, 2, 3, 4, 5, 6), { taste: 'a' }),
				source(0.5, movies(11, 12, 13), { taste: 'b' })
			],
			none,
			'movie'
		);
		expect(picks.map((title) => title.id)).toEqual([1, 11, 2, 3, 12, 4, 5, 13, 6]);
	});

	it('gives a tie of tastes to the best title', () => {
		const a = summary('movie', 1, [], 6);
		const b = summary('movie', 2, [], 8);
		const picks = topPicks(
			[source(1, [a], { taste: 'a' }), source(1, [b], { taste: 'b' })],
			none,
			'movie'
		);
		expect(ids(picks)).toEqual(['movie:2', 'movie:1']);
	});

	it('counts a title in the taste of the source that gives it the most', () => {
		// A (taste a, 1) gives P1 1, P2 0.75, P3 0.5; B (taste b, 0.4) gives P3 0.4 and S 0.4 × 2/3.
		// P3 answers taste a: a's titles rank P1, P3, P2 and b's S alone, so S takes the second
		// place (0.4 against a's 1/3) and P3 the third.
		const picks = topPicks(
			[source(1, movies(1, 2, 3), { taste: 'a' }), source(0.4, movies(3, 4), { taste: 'b' })],
			none,
			'movie'
		);
		expect(picks.map((title) => title.id)).toEqual([1, 4, 3, 2]);
	});

	it('leaves out the excluded titles', () => {
		const picks = topPicks(
			[source(1, [summary('tv', 1), summary('tv', 2), summary('movie', 1)])],
			new Set(['tv:2']),
			'tv'
		);
		expect(ids(picks)).toEqual(['tv:1']);
	});

	it(`offers at most ${String(MAXIMUM_TOP_PICKS)} titles, the best first`, () => {
		const titles = Array.from({ length: 310 }, (_, index) => summary('movie', index + 1));
		const picks = topPicks([source(1, titles)], none, 'movie');
		expect(picks).toHaveLength(300);
		expect(picks[0]?.id).toBe(1);
		expect(picks[299]?.id).toBe(300);
	});
});

describe('becauseYouWatched', () => {
	it('keeps the recommendations in their order, without the excluded titles', () => {
		const titles = movies(1, 2, 3, 4, 5);
		expect(ids(becauseYouWatched(titles, new Set(['movie:2'])))).toEqual([
			'movie:1',
			'movie:3',
			'movie:4',
			'movie:5'
		]);
	});

	it('offers nothing when fewer than four remain', () => {
		expect(becauseYouWatched(movies(1, 2, 3, 4), new Set(['movie:2']))).toEqual([]);
	});
});

describe('becauseSources', () => {
	it('takes the heaviest viewed source of each taste, then the next of each', () => {
		const four = movies(1, 2, 3, 4);
		const sources = [
			source(0.9, four, { taste: 'a', name: 'A2' }),
			source(1, four, { taste: 'a', name: 'A1' }),
			source(0.8, four, { taste: 'b', name: 'B1' }),
			source(0.7, four, { taste: 'a', name: 'A3' }),
			source(0.95, four, { taste: 'c', name: 'Listed', viewed: false }),
			source(0.6, four, { taste: 'c', name: 'C1' })
		];
		expect(becauseSources(sources, none).map((loaded) => loaded.name)).toEqual([
			'A1',
			'B1',
			'C1',
			'A2',
			'A3'
		]);
	});

	it('skips a source with too few titles left', () => {
		const sources = [
			source(1, movies(1, 2, 3, 4), { name: 'Thin' }),
			source(0.5, movies(5, 6, 7, 8), { name: 'Full' })
		];
		expect(becauseSources(sources, new Set(['movie:1'])).map((loaded) => loaded.name)).toEqual([
			'Full'
		]);
	});
});
