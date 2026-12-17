/**
 * Tests of the search page's query and scope in its URL.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { MAXIMUM_QUERY_LENGTH, querySearch, readQuery, readScope } from './search-query.ts';

describe('readQuery', () => {
	it('reads the query, cut to its maximum length', () => {
		expect(readQuery(new URLSearchParams('query=dune'))).toBe('dune');
		expect(readQuery(new URLSearchParams(`query=${'a'.repeat(150)}`))).toHaveLength(
			MAXIMUM_QUERY_LENGTH
		);
		expect(readQuery(new URLSearchParams())).toBe('');
	});
});

describe('querySearch', () => {
	it('writes the trimmed query, and nothing for a blank one', () => {
		expect(querySearch('  la haine ', 'all')).toBe('query=la+haine');
		expect(querySearch('   ', 'all')).toBe('');
	});

	it('writes the scope, unless it is everything', () => {
		expect(querySearch('dune', 'movies')).toBe('query=dune&in=movies');
		expect(querySearch(' ', 'anime')).toBe('in=anime');
	});
});

describe('readScope', () => {
	it('reads the scope, everything when missing or unknown', () => {
		expect(readScope(new URLSearchParams('query=dune&in=series'))).toBe('series');
		expect(readScope(new URLSearchParams('in=people'))).toBe('all');
		expect(readScope(new URLSearchParams())).toBe('all');
	});
});
