/**
 * Tests of the formatting that doesn't depend on the locale: runtimes split into hours and
 * minutes, ages, and lists of names (in the interface's language).
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { calendarDateSchema } from '#lib/catalog/calendar-date.ts';
import { formatNameList, formatPlaybackTime, yearsBetween } from './format.ts';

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

describe('formatNameList', () => {
	it.each([
		[['Alex'], 'Alex'],
		[['Alex', 'Sam'], 'Alex and Sam'],
		[['Alex', 'Sam', 'Kim'], 'Alex, Sam, and Kim']
	])('%j: %s', (names, expected) => {
		expect(formatNameList(names)).toBe(expected);
	});
});

describe('formatPlaybackTime', () => {
	it.each([
		[0, '0:00'],
		[5.9, '0:05'],
		[245, '4:05'],
		[3600, '1:00:00'],
		[3729, '1:02:09'],
		[-3, '0:00']
	])('%f s: %s', (value, expected) => {
		expect(formatPlaybackTime(value)).toBe(expected);
	});
});
