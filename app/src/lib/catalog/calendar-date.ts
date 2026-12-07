/**
 * Calendar dates (`YYYY-MM-DD`, without a time or a time zone), the form TMDB gives release and
 * air dates in, and "today" as a calendar date in the user's time zone, the one the rule that
 * nothing unaired is shown compares them to. Calendar dates compare as strings.
 * @module
 */

import * as v from 'valibot';
import type { Clock } from '#lib/clock.ts';

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/;

/**
 * The calendar date `text` starts with, when it is a real date: `YYYY-MM-DD`, alone or followed
 * by a time (`2016-11-10T00:00:00.000Z`, the form of TMDB's release dates, whose date part is
 * the date in the release's country).
 *
 * @example
 * calendarDatePart('2016-11-10T00:00:00.000Z'); // '2016-11-10'
 * calendarDatePart('2016-02-30'); // undefined: no such day
 * calendarDatePart(''); // undefined: TMDB's empty date
 */
function calendarDatePart(text: string): string | undefined {
	const match = CALENDAR_DATE.exec(text);
	if (match === null) return undefined;
	const [, year = '', month = '', day = ''] = match;
	const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
	const exists =
		date.getUTCFullYear() === Number(year) &&
		date.getUTCMonth() === Number(month) - 1 &&
		date.getUTCDate() === Number(day);
	return exists ? `${year}-${month}-${day}` : undefined;
}

/**
 * Validates a calendar date (see {@link calendarDatePart} for the accepted forms), keeps only its
 * date part and brands it as a {@link CalendarDate}.
 */
export const calendarDateSchema = v.pipe(
	v.string(),
	v.transform(calendarDatePart),
	v.string('expected a calendar date (YYYY-MM-DD)'),
	v.brand('CalendarDate')
);

/** A calendar date, `YYYY-MM-DD`. Two dates compare with `<`, `<=` and `===` as strings. */
export type CalendarDate = v.InferOutput<typeof calendarDateSchema>;

/**
 * The year of `date`.
 *
 * @example
 * calendarYear(date('2026-12-07')); // 2026
 */
export function calendarYear(date: CalendarDate): number {
	return Number(date.slice(0, 4));
}

/**
 * Today's date in `timeZone` (an IANA time zone name, the user's own in the app), from `clock`.
 *
 * @example
 * today(fixedClock('2026-12-07T23:30:00Z'), 'UTC'); // '2026-12-07'
 * today(fixedClock('2026-12-07T23:30:00Z'), 'Pacific/Auckland'); // '2026-12-08'
 */
export function today(clock: Clock, timeZone: string): CalendarDate {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(clock.now());
	const part = (type: Intl.DateTimeFormatPartTypes): string =>
		parts.find((candidate) => candidate.type === type)?.value ?? '';
	return v.parse(calendarDateSchema, `${part('year')}-${part('month')}-${part('day')}`);
}
