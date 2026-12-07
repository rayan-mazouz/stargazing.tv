/**
 * Tests of a person's page, on the recorded Denis Villeneuve (credits in front of and behind the
 * camera, unaired and undated titles) and on hand-written credits.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { recordedFixture } from './fixtures/recorded-fixtures.ts';
import { rulesOn } from './fixtures/values.ts';
import { personDetails, personSchema } from './person.ts';

const fixture = recordedFixture('person-denis-villeneuve');

describe('personDetails', () => {
	it('maps the recorded person, with aired titles only, newest first', () => {
		const result = personDetails(v.parse(personSchema, fixture.body), rulesOn(fixture.recordedOn));
		if (!result.ok) throw new Error('expected the person');
		const person = result.value;
		expect(person).toMatchObject({
			id: 137427,
			name: 'Denis Villeneuve',
			profilePath: '/433lXlkdMGXzrpwnKM4Ul1sln15.jpg',
			birthday: '1967-10-03',
			deathday: undefined,
			placeOfBirth: 'Gentilly, Québec, Canada',
			knownForDepartment: 'Directing',
			links: [{ site: 'imdb', url: 'https://www.imdb.com/name/nm0898288/' }]
		});
		expect(person.biography?.startsWith('Denis Villeneuve (born October 3, 1967)')).toBe(true);
		expect(person.credits).toHaveLength(57);
		expect(
			person.credits
				.slice(0, 4)
				.map((credit) => [credit.title.id, credit.title.releaseDate, credit.roles])
		).toEqual([
			[1351951, '2026-12-04', ['Self']],
			[1248832, '2026-09-28', ['Thanks']],
			[1425725, '2025-02-19', ['Self']],
			[693134, '2024-02-27', ['Screenplay', 'Director', 'Producer']]
		]);
		expect(person.credits.map((credit) => credit.title.id)).not.toContain(1170608);
	});

	it('merges the credits of a title and drops adult, undated and unaired ones', () => {
		const movie = { id: 1, title: 'A', release_date: '2020-01-01', media_type: 'movie' };
		const person = v.parse(personSchema, {
			id: 2,
			name: 'B',
			combined_credits: {
				cast: [
					{ ...movie, character: 'Hero' },
					{ id: 3, name: 'C', first_air_date: '2021-05-05', media_type: 'tv', character: '' },
					{ id: 4, title: 'D', release_date: '2027-01-01', media_type: 'movie', character: 'X' },
					{ id: 5, title: 'E', release_date: '', media_type: 'movie', character: 'Y' },
					{ id: 6, title: 'F', release_date: '2019-01-01', media_type: 'movie', adult: true },
					{ id: 7, name: 'G', media_type: 'person' }
				],
				crew: [
					{ ...movie, job: 'Director' },
					{ ...movie, job: 'Director' }
				]
			}
		});
		const result = personDetails(person, rulesOn('2026-12-07'));
		expect(
			result.ok &&
				result.value.credits.map((credit) => [credit.title.kind, credit.title.id, credit.roles])
		).toEqual([
			['tv', 3, []],
			['movie', 1, ['Hero', 'Director']]
		]);
	});

	it("is notFound for an adult performer's page, unless adult titles are shown", () => {
		const performer = v.parse(personSchema, { id: 2, name: 'B', adult: true });
		expect(personDetails(performer, rulesOn('2026-12-07'))).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});
		expect(personDetails(performer, rulesOn('2026-12-07', { showAdult: true }))).toMatchObject({
			ok: true,
			value: { id: 2, name: 'B' }
		});
	});
});
