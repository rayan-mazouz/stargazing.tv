/**
 * Search: TMDB's multi search, which finds movies, series and people in one list. Titles go
 * through the same rules as every list (aired, the content filters); people come as
 * {@link PersonSummary}, adult performers only with "Show adult titles" on.
 * Results arrive page by page behind the catalog's cursors.
 * @module
 */

import * as v from 'valibot';
import { ANIMATION_GENRE_ID } from './anime.ts';
import { tmdbIdSchema, type TmdbId } from './ids.ts';
import type { ImagePath } from './images.ts';
import type { CatalogRules } from './content-rules.ts';
import {
	movieItemEntries,
	movieSummary,
	nameField,
	seriesItemEntries,
	seriesSummary,
	type TitleSummary
} from './title-summary.ts';
import {
	flagField,
	listOf,
	optionalCountField,
	optionalImageField,
	optionalTextField,
	pageOf
} from './tmdb-fields.ts';
import type { TmdbRequest } from './tmdb-request.ts';

/**
 * What a search looks among: everything (movies, series and people), or one browse page's titles
 * (movies, series, or anime: animated movies and series, by TMDB's Animation genre, since search
 * results carry no keywords).
 */
export type SearchScope = 'all' | 'movies' | 'series' | 'anime';

/** Whether `result` belongs in a search among `scope`. */
export function inScope(result: SearchResult, scope: SearchScope): boolean {
	switch (scope) {
		case 'all':
			return true;
		case 'movies':
			return result.kind === 'movie';
		case 'series':
			return result.kind === 'tv';
		case 'anime':
			return result.kind !== 'person' && result.genreIds.includes(ANIMATION_GENRE_ID);
		default: {
			const unknownScope: never = scope;
			return unknownScope;
		}
	}
}

/** A person as search results show them. */
export interface PersonSummary {
	readonly kind: 'person';
	readonly id: TmdbId;
	readonly name: string;
	readonly profilePath?: ImagePath | undefined;
	/** What they are known for: `Acting`, `Directing`, `Writing`, … */
	readonly knownForDepartment?: string | undefined;
}

/** One search result: a title or a person, told apart by `kind`. */
export type SearchResult = TitleSummary | PersonSummary;

/**
 * The request for page `page` of the search for `query` (already trimmed, not empty), with adult
 * results when `includeAdult`.
 */
export function searchRequest(query: string, includeAdult: boolean, page: number): TmdbRequest {
	return {
		path: '/search/multi',
		parameters: { query, include_adult: String(includeAdult), page: String(page) }
	};
}

/** A person TMDB's search for people found. */
export interface FoundPerson {
	readonly id: TmdbId;
	readonly name: string;
	/** TMDB's popularity: a few units for a known actor or director, under 1 for most people. */
	readonly popularity: number;
}

/** The request for the first page of the people named `query`, with adult performers when `includeAdult`. */
export function personSearchRequest(query: string, includeAdult: boolean): TmdbRequest {
	return {
		path: '/search/person',
		parameters: { query, include_adult: String(includeAdult), page: '1' }
	};
}

/** Validates TMDB's response to {@link personSearchRequest}. */
export const personSearchSchema = v.object({
	results: listOf(
		v.object({
			id: tmdbIdSchema,
			name: nameField,
			popularity: optionalCountField,
			adult: flagField
		})
	)
});

const searchItemSchema = v.variant('media_type', [
	v.object({ ...movieItemEntries, media_type: v.literal('movie') }),
	v.object({ ...seriesItemEntries, media_type: v.literal('tv') }),
	v.object({
		media_type: v.literal('person'),
		id: tmdbIdSchema,
		name: nameField,
		profile_path: optionalImageField,
		known_for_department: optionalTextField,
		adult: flagField
	})
]);

/** Validates a page of TMDB's response to {@link searchRequest}. */
export const searchPageSchema = pageOf(searchItemSchema);

/** One result of TMDB's multi search, validated. */
export type SearchItem = v.InferOutput<typeof searchItemSchema>;

/** The result to show for `item` under `rules`, or `undefined` when they hide it. */
export function searchResult(item: SearchItem, rules: CatalogRules): SearchResult | undefined {
	switch (item.media_type) {
		case 'movie':
			return movieSummary(item, rules);
		case 'tv':
			return seriesSummary(item, rules);
		case 'person':
			return item.adult && !rules.filters.showAdult
				? undefined
				: {
						kind: 'person',
						id: item.id,
						name: item.name,
						profilePath: item.profile_path,
						knownForDepartment: item.known_for_department
					};
		default: {
			const unknownType: never = item;
			return unknownType;
		}
	}
}
