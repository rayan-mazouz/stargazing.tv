/**
 * Tests of calendar dates: which strings TMDB sends are read as dates, and "today" in the user's
 * time zone around midnight.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { fixedClock } from '#lib/clock.ts';
import { calendarDateSchema, calendarYear, today } from './calendar-date.ts';

describe('calendarDateSchema', () => {
	it.each([
		['2016-11-10', '2016-11-10'],
		['2016-11-10T00:00:00.000Z', '2016-11-10'],
		['2024-02-29', '2024-02-29']
	])('reads %s as %s', (text, date) => {
		expect(v.parse(calendarDateSchema, text)).toBe(date);
	});

	it.each([
		['an empty string', ''],
		['a day that does not exist', '2023-02-29'],
		['month 13', '2023-13-01'],
		['a short year', '23-01-01'],
		['a date with text after it', '2023-01-01 and more'],
		['a slash-separated date', '2023/01/01']
	])('refuses %s', (_reason, text) => {
		expect(v.is(calendarDateSchema, text)).toBe(false);
	});
});

describe('today', () => {
	it('is the date in UTC for UTC', () => {
		expect(today(fixedClock('2026-12-07T23:30:00Z'), 'UTC')).toBe('2026-12-07');
	});

	it('is already tomorrow east of UTC', () => {
		expect(today(fixedClock('2026-12-07T23:30:00Z'), 'Pacific/Auckland')).toBe('2026-12-08');
	});

	it('is still yesterday west of UTC', () => {
		expect(today(fixedClock('2026-12-08T03:00:00Z'), 'America/New_York')).toBe('2026-12-07');
	});
});

describe('calendarYear', () => {
	it("is the year of the user's day, which may be ahead of UTC's", () => {
		expect(calendarYear(today(fixedClock('2026-12-31T23:30:00Z'), 'Pacific/Auckland'))).toBe(2027);
		expect(calendarYear(today(fixedClock('2026-12-31T23:30:00Z'), 'UTC'))).toBe(2026);
	});
});
