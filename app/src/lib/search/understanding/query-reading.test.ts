/**
 * Tests of query reading: rule words, concepts by their longest phrases, phrases named as
 * concepts keeping their rule words, unknown phrases, and "like" titles.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { NamedConcept } from './concept.ts';
import { ConceptIndex } from './concept-index.ts';
import { readQuery } from './query-reading.ts';
import { queryWords } from './query-words.ts';

const KOREAN: NamedConcept = { phrases: ['korean'], concept: { originCountries: ['KR'] } };
const K_DRAMA: NamedConcept = {
	phrases: ['k drama'],
	concept: { originCountries: ['KR'], impliedKind: 'tv' }
};
const DRAMA: NamedConcept = { phrases: ['drama'], concept: { originalLanguages: ['xx'] } };
const NEW_ZEALAND: NamedConcept = {
	phrases: ['new zealand'],
	concept: { originCountries: ['NZ'] }
};

const index = new ConceptIndex(
	[KOREAN, K_DRAMA, DRAMA, NEW_ZEALAND],
	[
		{ id: 5, name: 'zombie' },
		{ id: 7, name: 'space' }
	]
);

function read(text: string): ReturnType<typeof readQuery> {
	return readQuery(queryWords(text), index);
}

describe('readQuery', () => {
	it('reads the kinds, order and period, and the concepts between them', () => {
		expect(read('best korean zombie movies of the 2010s')).toEqual({
			kinds: ['movie'],
			sort: 'rating',
			released: { from: '2010-01-01', until: '2019-12-31' },
			concepts: [{ originCountries: ['KR'] }, { keywords: [5] }],
			likeTitle: undefined,
			unknownPhrases: []
		});
	});

	it('covers a run with its longest phrases first', () => {
		expect(read('k drama').concepts).toEqual([K_DRAMA.concept]);
	});

	it('keeps the rule words of a phrase named as a concept', () => {
		const reading = read('new zealand space');
		expect(reading.sort).toBeUndefined();
		expect(reading.concepts).toEqual([{ originCountries: ['NZ'] }, { keywords: [7] }]);
	});

	it('leaves the phrases it can’t place, split at rule words', () => {
		expect(read('tom cruise space movies with nicole kidman').unknownPhrases).toEqual([
			'tom cruise',
			'nicole kidman'
		]);
	});

	it('reads a year only beside other words', () => {
		expect(read('2012').released).toBeUndefined();
		expect(read('2012').unknownPhrases).toEqual(['2012']);
		expect(read('2012 movies').released).toEqual({ from: '2012-01-01', until: '2012-12-31' });
	});

	it('reads the title after "like" apart, and no kind for "show me"', () => {
		expect(read('show me korean shows like squid game')).toEqual({
			kinds: ['tv'],
			sort: undefined,
			released: undefined,
			concepts: [{ originCountries: ['KR'] }],
			likeTitle: 'squid game',
			unknownPhrases: []
		});
		expect(read('show me something funny').kinds).toEqual([]);
	});
});
