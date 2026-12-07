/**
 * Tests of the browse pages' filters: reading them from the URL, writing them back, and the
 * discover query they make.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { browseSearch, discoverQuery, readBrowseFilters } from './browse-query.ts';

describe('readBrowseFilters', () => {
	it('reads every filter', () => {
		const search = new URLSearchParams('kind=movie&genre=18&year=2024&rating=7&sort=rating');
		expect(readBrowseFilters('anime', search, 2026)).toEqual({
			kind: 'movie',
			genre: 18,
			year: 2024,
			minimumRating: 7,
			sort: 'rating'
		});
	});

	it('falls back to the defaults on invalid or unoffered values', () => {
		const search = new URLSearchParams('kind=movie&genre=-3&year=2027&rating=7.5&sort=random');
		expect(readBrowseFilters('series', search, 2026)).toEqual({
			kind: 'tv',
			genre: undefined,
			year: undefined,
			minimumRating: undefined,
			sort: 'popularity'
		});
	});

	it('lists movies on the Movies page and series on the others by default', () => {
		const none = new URLSearchParams();
		expect(readBrowseFilters('movies', none, 2026).kind).toBe('movie');
		expect(readBrowseFilters('anime', none, 2026).kind).toBe('tv');
	});
});

describe('browseSearch', () => {
	it('writes only what differs from the defaults', () => {
		expect(browseSearch('movies', { kind: 'movie', sort: 'popularity' }).toString()).toBe('');
		expect(
			browseSearch('anime', {
				kind: 'movie',
				genre: undefined,
				year: 1999,
				sort: 'releaseDate'
			}).toString()
		).toBe('kind=movie&year=1999&sort=releaseDate');
	});
});

describe('discoverQuery', () => {
	it('asks for anime on the Anime page only', () => {
		expect(discoverQuery('anime', { kind: 'tv', sort: 'rating' })).toMatchObject({
			kind: 'tv',
			anime: true,
			sort: 'rating'
		});
		expect(discoverQuery('series', { kind: 'tv', sort: 'rating' }).anime).toBe(false);
	});
});
