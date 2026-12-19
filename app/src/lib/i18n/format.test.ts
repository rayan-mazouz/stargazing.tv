/**
 * Tests of the formatting: runtimes split into hours and minutes, ages, playback times, and what
 * follows the interface's language (lists of names, language names, numbers).
 * @module
 */

import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calendarDateSchema } from '#lib/catalog/calendar-date.ts';
import {
	formatLanguage,
	formatNameList,
	formatPlaybackTime,
	formatRating,
	formatRuntime,
	yearsBetween
} from './format.ts';
import type { Language } from './language.ts';
import { baseLocale, overwriteGetLocale } from './messages/runtime.js';

/** Makes the interface speak `language` until the test ends. */
function speak(language: Language): void {
	overwriteGetLocale(() => language);
}

// The device's languages choose the formatting's region: fixed, whatever the machine's.
beforeEach(() => {
	vi.stubGlobal('navigator', { languages: ['en-US'] });
});

afterEach(() => {
	overwriteGetLocale(() => baseLocale);
	vi.unstubAllGlobals();
});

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

describe('in the interface’s language', () => {
	it('formats in English', () => {
		speak('en');
		expect(formatNameList(['Alex', 'Sam', 'Kim'])).toBe('Alex, Sam, and Kim');
		expect(formatLanguage('ja')).toBe('Japanese');
		expect(formatRating(7.84)).toBe('7.8');
	});

	it('formats in French, language names starting with a capital', () => {
		speak('fr');
		expect(formatNameList(['Alex', 'Sam', 'Kim'])).toBe('Alex, Sam et Kim');
		expect(formatLanguage('ja')).toBe('Japonais');
		expect(formatRating(7.84)).toBe('7,8');
		// `Intl` keeps a number and its unit together with a no-break space.
		expect(formatRuntime(112)).toBe('1h 52\u00a0min');
	});

	it('shows a code `Intl` refuses as it is', () => {
		speak('fr');
		expect(formatLanguage('not a code')).toBe('not a code');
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
