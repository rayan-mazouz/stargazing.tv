/**
 * What a list shows of a title (home rows, browse, search, recommendations, filmographies): the
 * schemas of TMDB's list items for movies and series, and their mapping to {@link TitleSummary},
 * which drops anything unaired and the titles the content filters hide. A movie is judged by its
 * primary release date (its earliest release anywhere), the date its page judges it by; a list
 * item carries no status, which only the page checks (see `docs/architecture/catalog.md`).
 * @module
 */

import * as v from 'valibot';
import { airedDate } from './aired.ts';
import type { CalendarDate } from './calendar-date.ts';
import { passesFilters, type CatalogRules } from './content-rules.ts';
import { genreIdSchema, tmdbIdSchema, type GenreId, type TitleKind, type TmdbId } from './ids.ts';
import type { ImagePath } from './images.ts';
import { ratingOf, type Rating } from './rating.ts';
import {
	flagField,
	listOf,
	optionalCountField,
	optionalDateField,
	optionalImageField,
	optionalLanguageField,
	optionalTextField
} from './tmdb-fields.ts';

/** A title as lists show it. */
export interface TitleSummary {
	readonly kind: TitleKind;
	readonly id: TmdbId;
	/** The title in English, or its original title. */
	readonly name: string;
	readonly overview?: string | undefined;
	readonly posterPath?: ImagePath | undefined;
	readonly backdropPath?: ImagePath | undefined;
	/** A movie's release date, a series' first air date: always today or earlier. */
	readonly releaseDate: CalendarDate;
	readonly rating?: Rating | undefined;
	readonly genreIds: readonly GenreId[];
	/** The language of its original version, as an ISO 639-1 code (`ko`, `ja`). */
	readonly originalLanguage?: string | undefined;
}

/** A required name: trimmed, not empty. */
export const nameField = v.pipe(v.string(), v.trim(), v.nonEmpty());

const commonEntries = {
	id: tmdbIdSchema,
	overview: optionalTextField,
	poster_path: optionalImageField,
	backdrop_path: optionalImageField,
	vote_average: optionalCountField,
	vote_count: optionalCountField,
	genre_ids: listOf(genreIdSchema),
	original_language: optionalLanguageField,
	adult: flagField,
	softcore: flagField
};

/** The entries of a movie in TMDB's lists. */
export const movieItemEntries = {
	...commonEntries,
	title: nameField,
	release_date: optionalDateField
};

/** The entries of a series in TMDB's lists. */
export const seriesItemEntries = {
	...commonEntries,
	name: nameField,
	first_air_date: optionalDateField
};

/** Validates a movie in one of TMDB's lists. */
export const movieItemSchema = v.object(movieItemEntries);

/** Validates a series in one of TMDB's lists. */
export const seriesItemSchema = v.object(seriesItemEntries);

/** A movie as TMDB's lists give it, validated. */
export type MovieItem = v.InferOutput<typeof movieItemSchema>;

/** A series as TMDB's lists give it, validated. */
export type SeriesItem = v.InferOutput<typeof seriesItemSchema>;

/**
 * The summary of a movie from a list, or `undefined` when the content filters hide it, or it has
 * no release date or isn't released by the rules' day.
 */
export function movieSummary(item: MovieItem, rules: CatalogRules): TitleSummary | undefined {
	const releaseDate = airedDate(item.release_date, rules.today);
	if (!passesFilters(item, rules.filters) || releaseDate === undefined) return undefined;
	return {
		kind: 'movie',
		id: item.id,
		name: item.title,
		overview: item.overview,
		posterPath: item.poster_path,
		backdropPath: item.backdrop_path,
		releaseDate,
		rating: ratingOf(item.vote_average, item.vote_count),
		genreIds: item.genre_ids,
		originalLanguage: item.original_language
	};
}

/**
 * The summary of a series from a list, or `undefined` when the content filters hide it, or its
 * first episode has no date or hasn't aired by the rules' day.
 */
export function seriesSummary(item: SeriesItem, rules: CatalogRules): TitleSummary | undefined {
	const releaseDate = airedDate(item.first_air_date, rules.today);
	if (!passesFilters(item, rules.filters) || releaseDate === undefined) return undefined;
	return {
		kind: 'tv',
		id: item.id,
		name: item.name,
		overview: item.overview,
		posterPath: item.poster_path,
		backdropPath: item.backdrop_path,
		releaseDate,
		rating: ratingOf(item.vote_average, item.vote_count),
		genreIds: item.genre_ids,
		originalLanguage: item.original_language
	};
}
