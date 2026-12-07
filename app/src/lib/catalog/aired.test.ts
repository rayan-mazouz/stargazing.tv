/**
 * Tests of the rule that nothing unaired is shown: dates against today, and a movie's primary
 * release date with its status.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { airedDate, releasedDate } from './aired.ts';
import { date } from './fixtures/values.ts';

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
