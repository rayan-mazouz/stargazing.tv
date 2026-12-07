/**
 * The rule that nothing unaired is shown (AGENTS.md, Data): a movie only once it is released, a
 * series once its first episode has aired, a season once one of its episodes has, an episode once
 * its air date has come. Anything without a date is hidden. Every list and page of the catalog
 * goes through these functions, with "today" in the user's time zone.
 * @module
 */

import type { CalendarDate } from './calendar-date.ts';
import type { RegionCode } from './region.ts';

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
 * The kinds of release TMDB lists for a movie in a country: a premiere (1, a festival or a
 * one-night event), a limited theatrical release (2), a theatrical release (3), a digital
 * release (4), a physical release (5), a TV broadcast (6).
 */
export type ReleaseType = 1 | 2 | 3 | 4 | 5 | 6;

/** One release of a movie in a country. */
export interface RegionalRelease {
	readonly region: RegionCode;
	readonly type: ReleaseType;
	readonly date: CalendarDate;
	/** The release's certification in that country (`PG-13`, `12`), when TMDB has one. */
	readonly certification?: string | undefined;
}

/** Releases the public can see: every type but a premiere. */
export const PUBLIC_RELEASE_TYPES: readonly ReleaseType[] = [2, 3, 4, 5, 6];

/**
 * A movie's release date for the user: the earliest public release (a premiere doesn't count) in
 * `region`, or, when TMDB lists none there, the movie's own release date (`primaryDate`, its
 * earliest release anywhere).
 */
export function movieReleaseDate(
	releases: readonly RegionalRelease[],
	region: RegionCode,
	primaryDate: CalendarDate | undefined
): CalendarDate | undefined {
	let earliest: CalendarDate | undefined;
	for (const release of releases) {
		if (release.region !== region || !PUBLIC_RELEASE_TYPES.includes(release.type)) continue;
		if (earliest === undefined || release.date < earliest) earliest = release.date;
	}
	return earliest ?? primaryDate;
}

/**
 * A movie's release date when it is released for the user, else `undefined`: TMDB's status is
 * `Released`, and its release date (see {@link movieReleaseDate}) is today or earlier.
 */
export function releasedDate(
	status: string | undefined,
	releaseDate: CalendarDate | undefined,
	today: CalendarDate
): CalendarDate | undefined {
	return status === 'Released' ? airedDate(releaseDate, today) : undefined;
}
