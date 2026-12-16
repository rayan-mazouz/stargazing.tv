/**
 * TMDB's keywords: the tags it puts on titles ("train", "space travel", "heist"), found by name,
 * which lists about a topic filter by (see `topic-lists`).
 * @module
 */

import * as v from 'valibot';
import { nameField } from './title-summary.ts';
import { listOf } from './tmdb-fields.ts';
import type { TmdbRequest } from './tmdb-request.ts';

/** One of TMDB's keywords. */
export interface Keyword {
	readonly id: number;
	readonly name: string;
}

/** The request for the first page of the keywords whose name matches `text` (trimmed). */
export function keywordSearchRequest(text: string): TmdbRequest {
	return { path: '/search/keyword', parameters: { query: text, page: '1' } };
}

/** Validates TMDB's response to {@link keywordSearchRequest}. */
export const keywordSearchSchema = v.object({
	results: listOf(
		v.object({ id: v.pipe(v.number(), v.safeInteger(), v.minValue(1)), name: nameField })
	)
});
