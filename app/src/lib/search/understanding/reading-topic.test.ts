/**
 * Tests of a reading's topic: kinds by words and concepts; parts merged; phrases TMDB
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
			]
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

	it('lists the words’ kinds, else the concepts’, else both', () => {
		const korean = reading({ kinds: ['movie'], concepts: [{ impliedKind: 'tv' }] });
		expect(readingTopic(korean, [])?.kinds).toEqual(['movie']);
		const kDrama = reading({ concepts: [{ impliedKind: 'tv', originCountries: ['KR'] }] });
		expect(readingTopic(kDrama, [])?.kinds).toEqual(['tv']);
		expect(readingTopic(kDrama, [])?.anime).toBe(false);
		const korea = reading({ concepts: [{ originCountries: ['KR'] }] });
		expect(readingTopic(korea, [])?.kinds).toEqual(['movie', 'tv']);
	});

	it('has no topic with an unplaced phrase, nothing understood, or only the shape of a like', () => {
		const korean = reading({ concepts: [{ originCountries: ['KR'] }] });
		expect(readingTopic(korean, [{ kind: 'unknown' }])).toBeUndefined();
		expect(readingTopic(reading({}), [])).toBeUndefined();
		const moviesLike = reading({ kinds: ['movie'], sort: 'rating', likeTitle: 'inception' });
		expect(readingTopic(moviesLike, [])).toBeUndefined();
		expect(readingTopic({ ...moviesLike, likeTitle: undefined }, [])?.kinds).toEqual(['movie']);
	});
});
