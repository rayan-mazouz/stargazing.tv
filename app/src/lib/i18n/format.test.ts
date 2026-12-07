/**
 * Tests of the formatting that doesn't depend on the locale: runtimes split into hours and
 * minutes, and ages.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { calendarDateSchema } from '#lib/catalog/calendar-date.ts';
import { yearsBetween } from './format.ts';

const date = (text: string) => v.parse(calendarDateSchema, text);

describe('yearsBetween', () => {
	it.each([
		['1967-10-03', '2026-12-07', 59],
		['1967-12-07', '2026-12-07', 59],
		['1967-12-08', '2026-12-07', 58],
		['2000-02-29', '2001-02-28', 0]
	])('from %s to %s: %i', (birth, end, expected) => {
		expect(yearsBetween(date(birth), date(end))).toBe(expected);
	});
});
