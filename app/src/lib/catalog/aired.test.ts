/**
 * Tests of the rule that nothing unaired is shown: dates against today, and a movie's primary
 * release date with its status.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { airedDate } from './aired.ts';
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
