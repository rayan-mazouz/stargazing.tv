/**
 * A collection's movies (a saga, a series of films): the schema of TMDB's `/collection/{id}` and
 * its mapping to the movies a list shows, through the rules of every list (released movies only,
 * the content filters), in release order, so a movie's page can show the rest of its saga.
 * @module
 */

import * as v from 'valibot';
import type { CatalogRules } from './content-rules.ts';
import { tmdbIdSchema, type TmdbId } from './ids.ts';
import { movieItemSchema, movieSummary, type TitleSummary } from './title-summary.ts';
import { listOf } from './tmdb-fields.ts';
import type { TmdbRequest } from './tmdb-request.ts';

/** The request for a collection's movies. */
export function collectionRequest(id: TmdbId): TmdbRequest {
	return { path: `/collection/${String(id)}` };
}

/** Validates TMDB's response to {@link collectionRequest}. */
export const collectionSchema = v.object({
	id: tmdbIdSchema,
	parts: listOf(movieItemSchema)
});

/** A collection as TMDB gives it, validated. */
export type CollectionResponse = v.InferOutput<typeof collectionSchema>;

function oldestFirst(first: TitleSummary, second: TitleSummary): number {
	if (first.releaseDate === second.releaseDate) return 0;
	return first.releaseDate < second.releaseDate ? -1 : 1;
}

/**
 * The collection's movies the rules show, oldest first (movies released the same day keep
 * TMDB's order).
 */
export function collectionMovies(
	collection: CollectionResponse,
	rules: CatalogRules
): readonly TitleSummary[] {
	return collection.parts
		.flatMap((part) => {
			const summary = movieSummary(part, rules);
			return summary === undefined ? [] : [summary];
		})
		.sort(oldestFirst);
}
