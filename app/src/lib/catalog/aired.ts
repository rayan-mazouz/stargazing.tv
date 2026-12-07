/**
 * The rule that nothing unaired is shown (AGENTS.md, Data): a movie only once it is released, a
 * series once its first episode has aired, a season once one of its episodes has, an episode once
 * its air date has come. Anything without a date is hidden. Every list and page of the catalog
 * goes through these functions, with "today" in the user's time zone. Dates are the same for
 * every user: a movie's is TMDB's primary release date, its earliest release anywhere.
 * @module
 */

import type { CalendarDate } from './calendar-date.ts';

/**
 * `date` when something dated so has aired (or been released) by `today`, else `undefined`. No
 * date means it hasn't.
 *
 * @example
 * airedDate(date('2026-12-07'), date('2026-12-07')); // '2026-12-07'
 * airedDate(date('2026-12-08'), date('2026-12-07')); // undefined
 */
export function airedDate(
	date: CalendarDate | undefined,
	today: CalendarDate
): CalendarDate | undefined {
	return date !== undefined && date <= today ? date : undefined;
}

/**
 * A movie's release date when it is released, else `undefined`: TMDB's status is `Released`, and
 * its primary release date (its earliest release anywhere) is today or earlier.
 */
export function releasedDate(
	status: string | undefined,
	releaseDate: CalendarDate | undefined,
	today: CalendarDate
): CalendarDate | undefined {
	return status === 'Released' ? airedDate(releaseDate, today) : undefined;
}
