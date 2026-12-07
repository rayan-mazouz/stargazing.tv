/**
 * Branded values for the catalog's tests, built through their schemas: dates, ids, regions.
 * @module
 */

import * as v from 'valibot';
import { calendarDateSchema, type CalendarDate } from '../calendar-date.ts';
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
