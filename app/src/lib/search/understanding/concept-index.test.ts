/**
 * Tests of the concept index: concepts by name (plurals aside, curated ones first), by meaning
 * above the thresholds for words and phrases, and keywords with their near neighbours.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { NamedConcept } from './concept.ts';
import { ConceptIndex } from './concept-index.ts';
import { fakeEmbedding } from './fake-embedding.ts';

const KOREAN: NamedConcept = { phrases: ['korean', 'korea'], concept: { originCountries: ['KR'] } };
const SCARY: NamedConcept = { phrases: ['scary'], concept: { anime: true } };

const keywords = [
	{ id: 1, name: 'Dog' },
	{ id: 2, name: 'Space' },
	{ id: 3, name: 'Outer Space' },
	{ id: 4, name: 'Space Opera' },
	{ id: 5, name: 'Zombie' },
	{ id: 6, name: 'Korea' }
];

// Similarities, from the vectors: puppies–dog 0.8, cat–dog 0.6, outer space–space 0.95,
// space opera–space 0.7, korean zombie–zombie 0.8.
const embedding = fakeEmbedding({
	dog: [1, 0, 0, 0],
	puppies: [0.8, 0.6, 0, 0],
	cat: [0.6, 0.8, 0, 0],
	space: [0, 0, 1, 0],
	'outer space': [0, 0.3122499, 0.95, 0],
	'space opera': [0, 0.7141428, 0.7, 0],
	zombie: [0, 0, 0, 1],
	'korean zombie': [0, 0.6, 0, 0.8]
});

describe('ConceptIndex', () => {
	it('finds a curated concept by name, before a keyword of the same name', () => {
		const index = new ConceptIndex([KOREAN, SCARY], keywords);
		expect(index.match(['scary'])).toEqual({ concept: { anime: true }, score: 1 });
		expect(index.match(['korea'])).toEqual({ concept: { originCountries: ['KR'] }, score: 1 });
	});

	it('finds keywords by name, plurals aside, without a model', () => {
		const index = new ConceptIndex([], keywords);
		expect(index.match(['dogs'])).toEqual({ concept: { keywords: [1] }, score: 1 });
		expect(index.match(['puppies'])).toBeUndefined();
		expect(index.names(['outer', 'spaces'])).toBe(true);
		expect(index.names(['outer'])).toBe(false);
	});

	it('finds a keyword by meaning above the word threshold only', () => {
		const index = new ConceptIndex([], keywords, embedding);
		expect(index.match(['puppies'])?.concept).toEqual({ keywords: [1] });
		expect(index.match(['puppies'])?.score).toBeCloseTo(0.8, 5);
		expect(index.match(['cat'])).toBeUndefined();
	});

	it('brings a keyword its near neighbours, nearest first', () => {
		const index = new ConceptIndex([], keywords, embedding);
		expect(index.match(['space'])).toEqual({ concept: { keywords: [2, 3] }, score: 1 });
	});

	it('asks more of a phrase of several words than of one word', () => {
		const index = new ConceptIndex([KOREAN], keywords, embedding);
		expect(index.match(['korean', 'zombie'])).toBeUndefined();
	});
});
