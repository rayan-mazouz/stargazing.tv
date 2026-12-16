/**
 * Tests of search results, on the recorded search for "dune" (movies, series and people, one
 * unreleased movie) and on hand-written results.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { recordedFixture } from './fixtures/recorded-fixtures.ts';
import { rulesOn } from './fixtures/values.ts';
import { searchPageSchema, searchResult } from './search.ts';

describe('searchResult', () => {
	it('keeps the recorded titles that are out, and the people', () => {
		const fixture = recordedFixture('search-dune');
		const page = v.parse(searchPageSchema, fixture.body);
		const results = page.results.flatMap((item) => {
			const result = searchResult(item, rulesOn(fixture.recordedOn));
			return result === undefined ? [] : [[result.kind, result.id]];
		});
		expect(results).toEqual([
			['movie', 438631],
			['tv', 90228],
			['movie', 693134],
			['movie', 841],
			['tv', 19566],
			['movie', 915935],
			['movie', 697620],
			['tv', 86046],
			['movie', 627150],
			['movie', 881460],
			['tv', 9156],
			['movie', 271683],
			['person', 3084139],
			['person', 1482685],
			['person', 3193287],
			['person', 4969607],
			['person', 2522265],
			['person', 4063700],
			['person', 1325979]
		]);
		expect(page.total_pages).toBe(66);
	});

	it('maps a person, drops adult performers, and skips other kinds of result', () => {
		const page = v.parse(searchPageSchema, {
			page: 1,
			total_pages: 1,
			results: [
				{
					media_type: 'person',
					id: 1,
					name: 'A',
					profile_path: '/a.jpg',
					known_for_department: 'Acting'
				},
				{ media_type: 'person', id: 2, name: 'B', adult: true },
				{ media_type: 'collection', id: 3, name: 'C' }
			]
		});
		expect(page.results.map((item) => searchResult(item, rulesOn('2026-12-07')))).toEqual([
			{ kind: 'person', id: 1, name: 'A', profilePath: '/a.jpg', knownForDepartment: 'Acting' },
			undefined
		]);
		expect(
			page.results.map((item) => searchResult(item, rulesOn('2026-12-07', { showAdult: true }))?.id)
		).toEqual([1, 2]);
	});
});
