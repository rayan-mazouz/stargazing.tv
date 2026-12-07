/**
 * Tests of the rule that nothing unaired is shown: dates against today, a movie's regional
 * release date, and its status.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { airedDate, movieReleaseDate, releasedDate, type RegionalRelease } from './aired.ts';
import { date, region } from './fixtures/values.ts';

const today = date('2026-12-07');

describe('airedDate', () => {
	it.each([
		['2026-12-06', '2026-12-06'],
		['2026-12-07', '2026-12-07'],
		['2026-12-08', undefined]
	])('%s: %s', (text, aired) => {
		expect(airedDate(date(text), today)).toBe(aired);
	});

	it('is undefined without a date', () => {
		expect(airedDate(undefined, today)).toBeUndefined();
	});
});

describe('movieReleaseDate', () => {
	const releases: RegionalRelease[] = [
		{ region: region('US'), type: 1, date: date('2002-04-02') },
		{ region: region('US'), type: 3, date: date('2002-09-27') },
		{ region: region('US'), type: 2, date: date('2002-09-20') },
		{ region: region('FR'), type: 3, date: date('2002-04-10') },
		{ region: region('DE'), type: 1, date: date('2001-02-01') }
	];

	it('is the earliest public release in the region, premieres excluded', () => {
		expect(movieReleaseDate(releases, region('US'), date('2001-07-20'))).toBe('2002-09-20');
		expect(movieReleaseDate(releases, region('FR'), date('2001-07-20'))).toBe('2002-04-10');
	});

	it("falls back to TMDB's own date when the region has only a premiere, or nothing", () => {
		expect(movieReleaseDate(releases, region('DE'), date('2001-07-20'))).toBe('2001-07-20');
		expect(movieReleaseDate(releases, region('GB'), date('2001-07-20'))).toBe('2001-07-20');
		expect(movieReleaseDate(releases, region('GB'), undefined)).toBeUndefined();
	});
});

describe('releasedDate', () => {
	it.each([
		['Released', '2026-12-07', '2026-12-07'],
		['Released', '2026-12-08', undefined],
		['Post Production', '2026-01-01', undefined],
		['In Production', '2026-01-01', undefined],
		['Planned', '2026-01-01', undefined]
	])('%s on %s: %s', (status, text, released) => {
		expect(releasedDate(status, date(text), today)).toBe(released);
	});

	it('is undefined without a date or a status', () => {
		expect(releasedDate('Released', undefined, today)).toBeUndefined();
		expect(releasedDate(undefined, date('2020-01-01'), today)).toBeUndefined();
	});
});
