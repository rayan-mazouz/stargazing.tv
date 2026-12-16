/**
 * Tests of credits: billing order and its cap, an actor of several characters once, the key crew grouped by person and sorted, on the
 * recorded aggregate credits of Cyberpunk: Edgerunners and on hand-written credits.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { CAST_LIMIT, movieCreditsSchema, seriesCreditsSchema } from './credits.ts';
import { recordedFixture } from './fixtures/recorded-fixtures.ts';

function person(id: number, extra: Record<string, unknown>): Record<string, unknown> {
	return { id, name: `Person ${String(id)}`, profile_path: null, ...extra };
}

describe('movieCreditsSchema', () => {
	it('keeps the cast in billing order, capped', () => {
		const cast = Array.from({ length: CAST_LIMIT + 5 }, (_, index) =>
			person(index + 1, { character: `Role ${String(index + 1)}`, order: CAST_LIMIT + 5 - index })
		);
		const credits = v.parse(movieCreditsSchema, { cast, crew: [] });
		expect(credits.cast).toHaveLength(CAST_LIMIT);
		expect(credits.cast[0]).toEqual({
			id: CAST_LIMIT + 5,
			name: `Person ${String(CAST_LIMIT + 5)}`,
			profilePath: undefined,
			characters: [`Role ${String(CAST_LIMIT + 5)}`]
		});
	});

	it('lists an actor of several characters once, at their first billing', () => {
		const credits = v.parse(movieCreditsSchema, {
			cast: [
				person(7, { character: 'Dr. Evil', order: 2 }),
				person(5, { character: 'Foxxy Cleopatra', order: 1 }),
				person(7, { character: 'Austin Powers', order: 0 }),
				person(7, { character: '', order: 3 })
			],
			crew: []
		});
		expect(credits.cast).toEqual([
			{
				id: 7,
				name: 'Person 7',
				profilePath: undefined,
				characters: ['Austin Powers', 'Dr. Evil']
			},
			{ id: 5, name: 'Person 5', profilePath: undefined, characters: ['Foxxy Cleopatra'] }
		]);
	});

	it('keeps the key crew, each person once, and the directors', () => {
		const credits = v.parse(movieCreditsSchema, {
			cast: [person(9, { character: '', order: 0 }), { name: 'No id', order: 1 }],
			crew: [
				person(1, { job: 'Art Direction' }),
				person(2, { job: 'Producer' }),
				person(3, { job: 'Screenplay' }),
				person(3, { job: 'Director' }),
				person(4, { job: 'Director' })
			]
		});
		expect(credits.cast).toEqual([
			{ id: 9, name: 'Person 9', profilePath: undefined, characters: [] }
		]);
		expect(credits.crew.map((member) => [member.id, member.jobs])).toEqual([
			[3, ['Director', 'Screenplay']],
			[4, ['Director']],
			[2, ['Producer']]
		]);
		expect(credits.directors.map((director) => director.id)).toEqual([3, 4]);
	});
});

describe('seriesCreditsSchema', () => {
	it('sorts the recorded key crew by job, then episodes, merging the departments of a person', () => {
		const body = recordedFixture('series-cyberpunk-edgerunners').body;
		const aggregate =
			typeof body === 'object' && body !== null && 'aggregate_credits' in body
				? body.aggregate_credits
				: undefined;
		const credits = v.parse(seriesCreditsSchema, aggregate);
		expect(credits.crew.map((member) => member.id)).toEqual([
			2383310, 1970560, 2814118, 2933079, 2933078, 3826342, 2933081, 3243420, 4501518, 3022718,
			2954951, 2843730, 3126439, 1164927, 1647650, 3581626, 3698999, 3698998, 8301, 1793268,
			1182783, 3581629, 3581628, 6564264, 1696365, 6564260
		]);
		expect(credits.crew.find((member) => member.id === 3581626)).toMatchObject({
			jobs: ['Story', 'Producer'],
			episodeCount: 40
		});
	});
});
