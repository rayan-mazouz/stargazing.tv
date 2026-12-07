/**
 * Tests of content ratings for the user's region, with the United States as the fallback.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import type { RegionalRelease } from './aired.ts';
import { contentRatingsSchema, movieContentRating, seriesContentRating } from './content-rating.ts';
import { date, region } from './fixtures/values.ts';

describe('movieContentRating', () => {
	const releases: RegionalRelease[] = [
		{ region: region('US'), type: 1, date: date('2002-04-02') },
		{ region: region('US'), type: 4, date: date('2019-12-17'), certification: 'PG' },
		{ region: region('US'), type: 3, date: date('2025-10-18'), certification: 'PG-13' },
		{ region: region('FR'), type: 5, date: date('2002-11-26'), certification: 'TP' },
		{ region: region('JP'), type: 3, date: date('2001-07-20') }
	];

	it("prefers the theatrical release's certification in the region", () => {
		expect(movieContentRating(releases, region('US'))).toBe('PG-13');
	});

	it("takes another release's certification when the theatrical one has none", () => {
		expect(movieContentRating(releases, region('FR'))).toBe('TP');
	});

	it('falls back to the United States', () => {
		expect(movieContentRating(releases, region('JP'))).toBe('PG-13');
		expect(movieContentRating(releases, region('GB'))).toBe('PG-13');
	});

	it('has none when no release is certified', () => {
		expect(movieContentRating([], region('US'))).toBeUndefined();
	});
});

describe('seriesContentRating', () => {
	const ratings = v.parse(contentRatingsSchema, {
		results: [
			{ iso_3166_1: 'US', rating: 'TV-MA' },
			{ iso_3166_1: 'DE', rating: '16' },
			{ iso_3166_1: 'FR', rating: '' }
		]
	});

	it("takes the region's rating, else the United States'", () => {
		expect(seriesContentRating(ratings, region('DE'))).toBe('16');
		expect(seriesContentRating(ratings, region('FR'))).toBe('TV-MA');
		expect(seriesContentRating(ratings, region('JP'))).toBe('TV-MA');
		expect(seriesContentRating(undefined, region('US'))).toBeUndefined();
	});
});
