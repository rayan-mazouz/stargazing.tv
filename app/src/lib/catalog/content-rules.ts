/**
 * The rules of what the catalog shows (AGENTS.md, Data): the content filters the user sets
 * ("Show adult titles", "Show sexually suggestive titles", for TMDB's `softcore` flag, "Show
 * specials") and the day the unaired rule compares dates to. They apply to everything a user browses, searches and opens on their own;
 * a watch-together room's title and episode bypass them all, since a participant chose them.
 * @module
 */

import { airedDate } from './aired.ts';
import type { CalendarDate } from './calendar-date.ts';

/** The user's content settings, as the catalog applies them. */
export interface ContentFilters {
	/** Show titles TMDB marks `adult` (and adult performers' pages). */
	readonly showAdult: boolean;
	/** Show titles TMDB marks `softcore`. */
	readonly showSoftcore: boolean;
	/** Show TMDB's season 0, after the numbered seasons. */
	readonly showSpecials: boolean;
}

/** The content filters of a new installation (AGENTS.md, Settled about how we work). */
export const DEFAULT_CONTENT_FILTERS: ContentFilters = {
	showAdult: false,
	showSoftcore: true,
	showSpecials: true
};

/** The rules the catalog applies on one call: nothing unaired by `today`, and the filters. */
export interface CatalogRules {
	/** The user's "today", in their time zone. */
	readonly today: CalendarDate;
	readonly filters: ContentFilters;
}

/**
 * Who a title's page (and its seasons) is loaded for: a user browsing on their own, to whom
 * every rule applies, or a watch-together room, whose title and episodes load whatever the
 * participant's settings. Lists inside the page (recommendations) follow the rules
 * either way.
 */
export type TitleAudience = 'browsing' | 'room';

/** What TMDB says about a title's content. */
export interface ContentFlags {
	readonly adult: boolean;
	readonly softcore: boolean;
}

/** Whether a title flagged `flags` passes `filters`. */
export function passesFilters(flags: ContentFlags, filters: ContentFilters): boolean {
	return (filters.showAdult || !flags.adult) && (filters.showSoftcore || !flags.softcore);
}

/**
 * Whether a title first released or aired on `date` and flagged `flags` shows to a user browsing
 * on their own: it has aired by `rules.today`, and passes their content filters.
 */
export function shownWhileBrowsing(
	date: CalendarDate | undefined,
	flags: ContentFlags,
	rules: CatalogRules
): boolean {
	return airedDate(date, rules.today) !== undefined && passesFilters(flags, rules.filters);
}
