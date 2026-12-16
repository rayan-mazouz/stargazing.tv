/**
 * Tests of a reading's topic: kinds by scope, words and concepts; parts merged; phrases TMDB
 * placed; no topic with an unplaced phrase or nothing understood.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { tmdbId } from '#lib/catalog/fixtures/values.ts';
import type { QueryReading } from './query-reading.ts';
import { readingTopic } from './reading-topic.ts';

function reading(parts: Partial<QueryReading>): QueryReading {
	return { kinds: [], concepts: [], unknownPhrases: [], ...parts };
}

describe('readingTopic', () => {
	it('merges the concepts and the placed phrases into one topic', () => {
		const topic = readingTopic(
			reading({
				concepts: [
					{ originCountries: ['KR'], keywords: [1, 2] },
					{ originCountries: ['JP'], originalLanguages: ['ja'], anime: true }
				],
				sort: 'rating'
			}),
			[
				{ kind: 'person', id: tmdbId(500) },
				{ kind: 'keywords', ids: [9] }
			],
			'all'
		);
		expect(topic).toEqual({
			kinds: ['movie', 'tv'],
			anime: true,
			genres: [],
			keywordGroups: [[1, 2], [9]],
			originCountries: ['KR', 'JP'],
			originalLanguages: ['ja'],
			people: [500],
			released: undefined,
			sort: 'rating'
		});
	});

	it('lists the scope’s kinds, else the words’, else the concepts’', () => {
		const korean = reading({ kinds: ['movie'], concepts: [{ impliedKind: 'tv' }] });
		expect(readingTopic(korean, [], 'series')?.kinds).toEqual(['tv']);
		expect(readingTopic(korean, [], 'all')?.kinds).toEqual(['movie']);
		const kDrama = reading({ concepts: [{ impliedKind: 'tv', originCountries: ['KR'] }] });
		expect(readingTopic(kDrama, [], 'all')?.kinds).toEqual(['tv']);
		expect(readingTopic(kDrama, [], 'anime')?.anime).toBe(true);
	});

	it('has no topic with an unplaced phrase, nothing understood, or only the shape of a like', () => {
		const korean = reading({ concepts: [{ originCountries: ['KR'] }] });
		expect(readingTopic(korean, [{ kind: 'unknown' }], 'all')).toBeUndefined();
		expect(readingTopic(reading({}), [], 'all')).toBeUndefined();
		const moviesLike = reading({ kinds: ['movie'], sort: 'rating', likeTitle: 'inception' });
		expect(readingTopic(moviesLike, [], 'all')).toBeUndefined();
		expect(readingTopic({ ...moviesLike, likeTitle: undefined }, [], 'all')?.kinds).toEqual([
			'movie'
		]);
	});
});
