/**
 * Formatting of dates, runtimes, playback times, languages and numbers with `Intl`, in the user's
 * own locale (AGENTS.md, Documentation): the interface's words are English, but a French user
 * still reads 7,8 and 1 h 52 min. Calendar dates are formatted as the day they name, whatever the
 * time zone; language names, being words, are in English.
 * @module
 */

import type { CalendarDate } from '#lib/catalog/calendar-date.ts';

/** The user's locales; `undefined` lets `Intl` use the browser's. */
const LOCALES = undefined;

const yearFormat = new Intl.DateTimeFormat(LOCALES, { year: 'numeric', timeZone: 'UTC' });
const dateFormat = new Intl.DateTimeFormat(LOCALES, { dateStyle: 'long', timeZone: 'UTC' });
const ratingFormat = new Intl.NumberFormat(LOCALES, {
	minimumFractionDigits: 1,
	maximumFractionDigits: 1
});
const dateTimeFormat = new Intl.DateTimeFormat(LOCALES, {
	dateStyle: 'medium',
	timeStyle: 'short'
});
const countFormat = new Intl.NumberFormat(LOCALES, { notation: 'compact' });
const integerFormat = new Intl.NumberFormat(LOCALES, { maximumFractionDigits: 0 });
const percentFormat = new Intl.NumberFormat(LOCALES, { style: 'percent' });
const hoursFormat = new Intl.NumberFormat(LOCALES, {
	style: 'unit',
	unit: 'hour',
	unitDisplay: 'narrow'
});
const minutesFormat = new Intl.NumberFormat(LOCALES, {
	style: 'unit',
	unit: 'minute',
	unitDisplay: 'short'
});

/** The day `date` names, at midnight UTC. */
function dayOf(date: CalendarDate): Date {
	return new Date(`${date}T00:00:00Z`);
}

/** `percent` (from 0 to 100) as a percentage, such as "4%" or "4 %". */
export function formatPercent(percent: number): string {
	return percentFormat.format(percent / 100);
}

/** The year of `date`, such as "2001". */
export function formatYear(date: CalendarDate): string {
	return yearFormat.format(dayOf(date));
}

/** `date` in full, such as "July 20, 2001". */
export function formatDate(date: CalendarDate): string {
	return dateFormat.format(dayOf(date));
}

/** A TMDB rating out of 10, with one decimal, such as "8.5". */
export function formatRating(average: number): string {
	return ratingFormat.format(average);
}

/** A count in short form, such as "2.2K". */
export function formatCount(count: number): string {
	return countFormat.format(count);
}

/** A runtime in minutes, such as "2h 5 min" or "45 min". */
export function formatRuntime(totalMinutes: number): string {
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	if (hours === 0) return minutesFormat.format(minutes);
	if (minutes === 0) return hoursFormat.format(hours);
	return `${hoursFormat.format(hours)} ${minutesFormat.format(minutes)}`;
}

/** The whole years from `birth` to `end` (calendar dates), such as an age. */
export function yearsBetween(birth: CalendarDate, end: CalendarDate): number {
	const years = Number(end.slice(0, 4)) - Number(birth.slice(0, 4));
	// Month and day compare as strings (`MM-DD`): before the birthday, a year is still to come.
	return end.slice(5) < birth.slice(5) ? years - 1 : years;
}

const clockFormat = new Intl.DateTimeFormat(LOCALES, { timeStyle: 'short' });
/** A list's joining words ("and") are words of the interface, so they are in its language. */
const nameListFormat = new Intl.ListFormat(['en'], { style: 'long', type: 'conjunction' });
/** Language names are words of the interface, so they are in its language. */
const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

/**
 * A position or duration in a video, as players write it: "4:05", "1:02:09". Digits only, the
 * same in every locale; a negative value counts as 0.
 */
export function formatPlaybackTime(totalSeconds: number): string {
	const whole = Math.max(0, Math.floor(totalSeconds));
	const hours = Math.floor(whole / 3600);
	const minutes = Math.floor((whole % 3600) / 60);
	const secondsPart = String(whole % 60).padStart(2, '0');
	if (hours === 0) return `${String(minutes)}:${secondsPart}`;
	return `${String(hours)}:${String(minutes).padStart(2, '0')}:${secondsPart}`;
}

/** `count` in full, such as "2,950". */
export function formatInteger(count: number): string {
	return integerFormat.format(count);
}

/** The local date and time of `time` (milliseconds since the Unix epoch), such as "Dec 7, 2026, 9:41 PM". */
export function formatDateTime(time: number): string {
	return dateTimeFormat.format(new Date(time));
}

/** The local clock time of `time` (milliseconds since the Unix epoch), such as "9:41 PM". */
export function formatClockTime(time: number): string {
	return clockFormat.format(new Date(time));
}

/** `names` as one list, such as "Alex, Sam, and Kim". */
export function formatNameList(names: readonly string[]): string {
	return nameListFormat.format(names);
}

/** The name of the language `code` (ISO 639-1) in the interface's language, or the code. */
export function formatLanguage(code: string): string {
	try {
		return languageNames.of(code) ?? code;
	} catch {
		// A code `Intl` refuses (a provider's own label): shown as it is.
		return code;
	}
}
