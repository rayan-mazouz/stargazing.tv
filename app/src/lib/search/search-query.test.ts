/**
 * Tests of the search page's query in its URL.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { MAXIMUM_QUERY_LENGTH, querySearch, readQuery } from './search-query.ts';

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
		expect(querySearch('  la haine ')).toBe('query=la+haine');
		expect(querySearch('   ')).toBe('');
	});
});
