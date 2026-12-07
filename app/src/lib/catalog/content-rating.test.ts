/**
 * Tests of content ratings: the United States' rating, for every user.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import {
	contentRatingsSchema,
	movieContentRating,
	releaseDatesSchema,
	seriesContentRating
} from './content-rating.ts';

describe('releaseDatesSchema', () => {
	it('keeps the releases in the United States only', () => {
		expect(
			v.parse(releaseDatesSchema, {
				results: [
					{
						iso_3166_1: 'FR',
						release_dates: [{ type: 3, release_date: '2002-04-10', certification: 'TP' }]
					},
					{
						iso_3166_1: 'US',
						release_dates: [
							{ type: 1, release_date: '2002-04-02', certification: '' },
							{ type: 3, release_date: '2002-09-20', certification: 'PG' }
						]
					}
				]
			})
		).toEqual([
			{ type: 1, certification: undefined },
			{ type: 3, certification: 'PG' }
		]);
	});

	it('is empty when the United States have no release', () => {
		expect(
			v.parse(releaseDatesSchema, {
				results: [{ iso_3166_1: 'FR', release_dates: [{ type: 3, certification: 'TP' }] }]
			})
		).toEqual([]);
	});
});

describe('movieContentRating', () => {
	it("prefers the theatrical release's certification", () => {
		expect(
			movieContentRating([
				{ type: 1 },
				{ type: 4, certification: 'PG' },
				{ type: 3, certification: 'PG-13' }
			])
		).toBe('PG-13');
	});

	it("takes another release's certification when the theatrical one has none", () => {
		expect(movieContentRating([{ type: 3 }, { type: 5, certification: 'R' }])).toBe('R');
	});

	it('has none when no release is certified', () => {
		expect(movieContentRating([{ type: 3 }])).toBeUndefined();
		expect(movieContentRating([])).toBeUndefined();
	});
});

describe('seriesContentRating', () => {
	it("takes the United States' rating, whatever the others", () => {
		const ratings = v.parse(contentRatingsSchema, {
			results: [
				{ iso_3166_1: 'DE', rating: '16' },
				{ iso_3166_1: 'US', rating: 'TV-MA' }
			]
		});
		expect(seriesContentRating(ratings)).toBe('TV-MA');
	});

	it('has none without a rating in the United States', () => {
		const ratings = v.parse(contentRatingsSchema, {
			results: [{ iso_3166_1: 'DE', rating: '16' }]
		});
		expect(seriesContentRating(ratings)).toBeUndefined();
		expect(seriesContentRating(undefined)).toBeUndefined();
	});
});
