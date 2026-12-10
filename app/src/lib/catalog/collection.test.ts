/**
 * Tests of a collection's movies, on the recorded Dune collection (two movies out, the third not
 * yet), and on hand-written variants of it: TMDB's order shuffled, flagged movies.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { collectionMovies, collectionSchema } from './collection.ts';
import { recordedFixture } from './fixtures/recorded-fixtures.ts';
import { rulesOn } from './fixtures/values.ts';

const fixture = recordedFixture('collection-dune');
const rules = rulesOn(fixture.recordedOn);
const response = v.parse(collectionSchema, fixture.body);

/** The recorded collection's movies as TMDB lists them, each with some fields replaced. */
function partsWith(change: (index: number) => Record<string, unknown>): unknown[] {
	const body = typeof fixture.body === 'object' && fixture.body !== null ? fixture.body : {};
	const parts = 'parts' in body && Array.isArray(body.parts) ? body.parts : [];
	return parts.map((part: unknown, index) =>
		typeof part === 'object' && part !== null ? { ...part, ...change(index) } : part
	);
}

/** The recorded collection with `parts` in place of its movies. */
function withParts(parts: unknown[]): v.InferOutput<typeof collectionSchema> {
	const body = typeof fixture.body === 'object' && fixture.body !== null ? fixture.body : {};
	return v.parse(collectionSchema, { ...body, parts });
}

describe('collectionMovies', () => {
	it('maps the released movies, oldest first', () => {
		expect(collectionMovies(response, rules)).toMatchObject([
			{
				kind: 'movie',
				id: 438631,
				name: 'Dune',
				releaseDate: '2021-09-15',
				posterPath: '/v1tRXZ4JtD2Iv6fjkPvT4GiwslV.jpg'
			},
			{ kind: 'movie', id: 693134, name: 'Dune: Part Two', releaseDate: '2024-02-27' }
		]);
	});

	it('shows a movie from its release day', () => {
		const names = collectionMovies(response, rulesOn('2026-12-15')).map((title) => title.name);
		expect(names).toEqual(['Dune', 'Dune: Part Two', 'Dune: Part Three']);
	});

	it("sorts by release date whatever TMDB's order", () => {
		const parts = partsWith(() => ({})).reverse();
		const ids = collectionMovies(withParts(parts), rulesOn('2027-01-01')).map((title) => title.id);
		expect(ids).toEqual([438631, 693134, 1170608]);
	});

	it('drops the movies the content filters hide, and those without a date', () => {
		const parts = partsWith((index) =>
			index === 0 ? { adult: true } : index === 1 ? { softcore: true } : { release_date: '' }
		);
		const ids = (filters: Parameters<typeof rulesOn>[1]): number[] =>
			collectionMovies(withParts(parts), rulesOn(fixture.recordedOn, filters)).map(
				(title) => title.id
			);
		expect(ids({})).toEqual([693134]);
		expect(ids({ showSoftcore: false })).toEqual([]);
		expect(ids({ showAdult: true })).toEqual([438631, 693134]);
	});

	it('refuses a response without an id', () => {
		expect(v.safeParse(collectionSchema, { parts: [] }).success).toBe(false);
	});
});
