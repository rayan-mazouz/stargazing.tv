/**
 * Tests of query words: normalization of case, accents, apostrophes and punctuation, and plurals.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { normalizedPhrase, queryWords, sameWords, wordKey } from './query-words.ts';

describe('queryWords', () => {
	it('lowercases, drops accents and apostrophes, and splits on punctuation', () => {
		expect(queryWords("  K-Drama: Amélie’s 80's  ")).toEqual(['k', 'drama', 'amelies', '80s']);
	});

	it('reads an ampersand as "and", and keeps letters of any script', () => {
		expect(queryWords('Rock&Roll 東京')).toEqual(['rock', 'and', 'roll', '東京']);
	});

	it('finds no words in punctuation alone', () => {
		expect(queryWords(' -- !? ')).toEqual([]);
		expect(normalizedPhrase('Space   Travel!')).toBe('space travel');
	});
});

describe('wordKey', () => {
	it('is the same for a word and its plural, and keeps short words and double s', () => {
		expect(wordKey('trains')).toBe(wordKey('train'));
		expect(wordKey('comedies')).toBe(wordKey('comedy'));
		expect(wordKey('movies')).toBe(wordKey('movie'));
		expect(wordKey('bus')).toBe('bus');
		expect(wordKey('boss')).toBe('boss');
	});

	it('compares phrases plurals aside', () => {
		expect(sameWords(['zombies', 'movie'], ['zombie', 'movies'])).toBe(true);
		expect(sameWords(['zombie'], ['zombie', 'movie'])).toBe(false);
	});
});
