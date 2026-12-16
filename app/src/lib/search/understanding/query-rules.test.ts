/**
 * Tests of the query rules: periods (decades, years), kinds, orders and "like" phrases.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { kindOf, periodOf, sortOf, splitLike } from './query-rules.ts';

describe('periodOf', () => {
	it('reads decades in every form', () => {
		const eighties = { from: '1980-01-01', until: '1989-12-31' };
		expect(periodOf('80s', false)).toEqual(eighties);
		expect(periodOf('1980s', false)).toEqual(eighties);
		expect(periodOf('eighties', false)).toEqual(eighties);
		expect(periodOf('00s', false)).toEqual({ from: '2000-01-01', until: '2009-12-31' });
		expect(periodOf('20s', false)).toEqual({ from: '2020-01-01', until: '2029-12-31' });
		expect(periodOf('30s', false)).toEqual({ from: '1930-01-01', until: '1939-12-31' });
	});

	it('reads a year only when allowed', () => {
		expect(periodOf('2019', true)).toEqual({ from: '2019-01-01', until: '2019-12-31' });
		expect(periodOf('2019', false)).toBeUndefined();
		expect(periodOf('1850', true)).toBeUndefined();
		expect(periodOf('dune', true)).toBeUndefined();
	});
});

describe('kinds and orders', () => {
	it('names the kinds and orders of their words only', () => {
		expect(kindOf('films')).toBe('movie');
		expect(kindOf('shows')).toBe('tv');
		expect(kindOf('drama')).toBeUndefined();
		expect(sortOf('best')).toBe('rating');
		expect(sortOf('latest')).toBe('releaseDate');
		expect(sortOf('space')).toBeUndefined();
	});
});

describe('splitLike', () => {
	it('splits the words before "like" or "similar to" from the title after', () => {
		expect(splitLike(['movies', 'like', 'the', 'matrix'])).toEqual({
			before: ['movies'],
			likeTitle: ['the', 'matrix']
		});
		expect(splitLike(['similar', 'to', 'dark'])).toEqual({ before: [], likeTitle: ['dark'] });
	});

	it('asks for no title without one after the words', () => {
		expect(splitLike(['movies', 'like'])).toEqual({
			before: ['movies', 'like'],
			likeTitle: undefined
		});
		expect(splitLike(['space'])).toEqual({ before: ['space'], likeTitle: undefined });
	});
});
