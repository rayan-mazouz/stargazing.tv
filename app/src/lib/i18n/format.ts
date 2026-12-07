/**
 * Formatting of dates, runtimes and numbers with `Intl`, in the user's own locale (AGENTS.md,
 * Documentation): the interface's words are English, but a French user still reads 7,8 and
 * 1 h 52 min. Calendar dates are formatted as the day they name, whatever the time zone.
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
const countFormat = new Intl.NumberFormat(LOCALES, { notation: 'compact' });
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
