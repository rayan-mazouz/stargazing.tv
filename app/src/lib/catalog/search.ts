/**
 * Search: TMDB's multi search, which finds movies, series and people in one list. Titles go
 * through the same rules as every list (aired, not adult); people come as {@link PersonSummary}.
 * Results arrive page by page behind the catalog's cursors.
 * @module
 */

import * as v from 'valibot';
import { tmdbIdSchema, type TmdbId } from './ids.ts';
import type { ImagePath } from './images.ts';
import type { CalendarDate } from './calendar-date.ts';
import {
	movieItemEntries,
	movieSummary,
	nameField,
	seriesItemEntries,
	seriesSummary,
	type TitleSummary
} from './title-summary.ts';
import { flagField, optionalImageField, optionalTextField, pageOf } from './tmdb-fields.ts';
import type { TmdbRequest } from './tmdb-request.ts';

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

/** The request for page `page` of the search for `query` (already trimmed, not empty). */
export function searchRequest(query: string, page: number): TmdbRequest {
	return {
		path: '/search/multi',
		parameters: { query, include_adult: 'false', page: String(page) }
	};
}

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

/** The result to show for `item` on `today`, or `undefined` when the rules hide it. */
export function searchResult(item: SearchItem, today: CalendarDate): SearchResult | undefined {
	switch (item.media_type) {
		case 'movie':
			return movieSummary(item, today);
		case 'tv':
			return seriesSummary(item, today);
		case 'person':
			return item.adult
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
