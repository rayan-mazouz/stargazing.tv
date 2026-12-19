/**
 * Formatting of dates, runtimes, playback times, languages and numbers with `Intl`, in the
 * interface's language (`language.ts`, `formattingLocale`: in the device's region when it speaks
 * that language, so a French interface writes 7,8 and 1h 52 min, a British one 20 July 2001).
 * The locale is read on every call, from the "Language" setting, so formatting in a template
 * follows a change of language at once. Calendar dates are formatted as the day they name,
 * whatever the time zone.
 * @module
 */

import type { CalendarDate } from '#lib/catalog/calendar-date.ts';
import { formattingLocale } from './language.ts';
import { getLocale } from './messages/runtime.js';

/** The `Intl` formatters of one locale. */
interface Formatters {
	readonly year: Intl.DateTimeFormat;
	readonly date: Intl.DateTimeFormat;
	readonly dateTime: Intl.DateTimeFormat;
	readonly clock: Intl.DateTimeFormat;
	readonly rating: Intl.NumberFormat;
	readonly count: Intl.NumberFormat;
	readonly integer: Intl.NumberFormat;
	readonly percent: Intl.NumberFormat;
	readonly hours: Intl.NumberFormat;
	readonly minutes: Intl.NumberFormat;
	readonly nameList: Intl.ListFormat;
	readonly languageNames: Intl.DisplayNames;
}

function createFormatters(locale: string): Formatters {
	return {
		year: new Intl.DateTimeFormat(locale, { year: 'numeric', timeZone: 'UTC' }),
		date: new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }),
		dateTime: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }),
		clock: new Intl.DateTimeFormat(locale, { timeStyle: 'short' }),
		rating: new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
		count: new Intl.NumberFormat(locale, { notation: 'compact' }),
		integer: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }),
		percent: new Intl.NumberFormat(locale, { style: 'percent' }),
		hours: new Intl.NumberFormat(locale, { style: 'unit', unit: 'hour', unitDisplay: 'narrow' }),
		minutes: new Intl.NumberFormat(locale, { style: 'unit', unit: 'minute', unitDisplay: 'short' }),
		nameList: new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }),
		languageNames: new Intl.DisplayNames(locale, { type: 'language' })
	};
}

/** Each locale's formatters, made once: creating `Intl` formatters is slow. */
const formattersByLocale = new Map<string, Formatters>();

/** The formatters of the interface's language now. */
function formatters(): Formatters {
	const locale = formattingLocale(getLocale(), navigator.languages);
	const existing = formattersByLocale.get(locale);
	if (existing !== undefined) return existing;
	const created = createFormatters(locale);
	formattersByLocale.set(locale, created);
	return created;
}

/** The day `date` names, at midnight UTC. */
function dayOf(date: CalendarDate): Date {
	return new Date(`${date}T00:00:00Z`);
}

/** `percent` (from 0 to 100) as a percentage, such as "4%" or "4 %". */
export function formatPercent(percent: number): string {
	return formatters().percent.format(percent / 100);
}

/** The year of `date`, such as "2001". */
export function formatYear(date: CalendarDate): string {
	return formatters().year.format(dayOf(date));
}

/** `date` in full, such as "July 20, 2001". */
export function formatDate(date: CalendarDate): string {
	return formatters().date.format(dayOf(date));
}

/** A TMDB rating out of 10, with one decimal, such as "8.5". */
export function formatRating(average: number): string {
	return formatters().rating.format(average);
}

/** A count in short form, such as "2.2K". */
export function formatCount(count: number): string {
	return formatters().count.format(count);
}

/** A runtime in minutes, such as "2h 5 min" or "45 min". */
export function formatRuntime(totalMinutes: number): string {
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	const { hours: hoursFormat, minutes: minutesFormat } = formatters();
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
	return formatters().integer.format(count);
}

/** The local date and time of `time` (milliseconds since the Unix epoch), such as "Dec 7, 2026, 9:41 PM". */
export function formatDateTime(time: number): string {
	return formatters().dateTime.format(new Date(time));
}

/** The local clock time of `time` (milliseconds since the Unix epoch), such as "9:41 PM". */
export function formatClockTime(time: number): string {
	return formatters().clock.format(new Date(time));
}

/** `names` as one list, such as "Alex, Sam, and Kim". */
export function formatNameList(names: readonly string[]): string {
	return formatters().nameList.format(names);
}

/**
 * The name of the language `code` (ISO 639-1) in the interface's language, or the code. It is
 * shown as a label (a menu's choice), so it starts with a capital, as French menus write it
 * ("Japonais", where `Intl` gives "japonais").
 */
export function formatLanguage(code: string): string {
	try {
		const name = formatters().languageNames.of(code) ?? code;
		return name.charAt(0).toLocaleUpperCase(getLocale()) + name.slice(1);
	} catch {
		// A code `Intl` refuses (a provider's own label): shown as it is.
		return code;
	}
}
