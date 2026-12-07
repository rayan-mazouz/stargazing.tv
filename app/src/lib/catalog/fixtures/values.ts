/**
 * Values for the catalog's tests, built through their schemas: dates, ids, regions, rules.
 * @module
 */

import * as v from 'valibot';
import { calendarDateSchema, type CalendarDate } from '../calendar-date.ts';
import {
	DEFAULT_CONTENT_FILTERS,
	type CatalogRules,
	type ContentFilters
} from '../content-rules.ts';
import { genreIdSchema, tmdbIdSchema, type GenreId, type TmdbId } from '../ids.ts';
import { regionCodeSchema, type RegionCode } from '../region.ts';

/** The calendar date `text`. */
export function date(text: string): CalendarDate {
	return v.parse(calendarDateSchema, text);
}

/** The TMDB id `value`. */
export function tmdbId(value: number): TmdbId {
	return v.parse(tmdbIdSchema, value);
}

/** The genre id `value`. */
export function genreId(value: number): GenreId {
	return v.parse(genreIdSchema, value);
}

/** The region `code`. */
export function region(code: string): RegionCode {
	return v.parse(regionCodeSchema, code);
}

/** The catalog's rules on the day `day`, with the default content filters unless `filters` change them. */
export function rulesOn(day: string, filters: Partial<ContentFilters> = {}): CatalogRules {
	return { today: date(day), filters: { ...DEFAULT_CONTENT_FILTERS, ...filters } };
}
