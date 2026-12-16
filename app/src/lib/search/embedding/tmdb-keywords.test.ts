/**
 * Tests of the keyword list's validation: its format name and version, and every keyword.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { parseKeywordList } from './tmdb-keywords.ts';

function list(keywords: unknown, version: unknown = 0): unknown {
	return { format: 'stargazing-search-keywords', version, keywords };
}

describe('parseKeywordList', () => {
	it('reads the keywords in order', () => {
		const result = parseKeywordList(
			list([
				[9663, 'sequel'],
				[4565, 'dystopia']
			])
		);
		expect(result).toEqual({
			ok: true,
			value: [
				{ id: 9663, name: 'sequel' },
				{ id: 4565, name: 'dystopia' }
			]
		});
	});

	it('refuses a file of another format', () => {
		expect(parseKeywordList({ format: 'other', version: 0, keywords: [] })).toEqual({
			ok: false,
			error: 'the file is not a keyword list'
		});
		expect(parseKeywordList(null)).toEqual({ ok: false, error: 'the file is not a keyword list' });
	});

	it('refuses another version, naming both', () => {
		expect(parseKeywordList(list([], 1))).toEqual({
			ok: false,
			error: 'the keyword list is version 1, and this app reads version 0'
		});
	});

	it.each([
		['an id of 0', [[0, 'sequel']]],
		['a fractional id', [[1.5, 'sequel']]],
		['an id beyond safe integers', [[2 ** 53, 'sequel']]],
		['an empty name', [[1, '']]],
		['an untrimmed name', [[1, ' sequel']]],
		['a missing name', [[1]]],
		[
			'a repeated id',
			[
				[1, 'sequel'],
				[1, 'prequel']
			]
		]
	])('refuses %s', (_, keywords) => {
		expect(parseKeywordList(list(keywords))).toEqual({
			ok: false,
			error: 'the keyword list is invalid'
		});
	});
});
