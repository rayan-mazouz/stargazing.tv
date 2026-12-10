/**
 * Reads the catalog's recorded fixtures (`recorded/*.json`, written by
 * `app/scripts/record-tmdb-fixtures.ts`): real TMDB responses, each with the request that
 * produced it and the day it was recorded, which tests use as "today". For unit tests, in Node.
 * @module
 */

import { readFileSync } from 'node:fs';
import * as v from 'valibot';
import { calendarDateSchema, type CalendarDate } from '../calendar-date.ts';
import type { TmdbRequest } from '../tmdb-request.ts';

/** The names of the recorded fixtures. */
export type RecordedFixtureName =
	| 'genres-movie'
	| 'genres-tv'
	| 'trending-movie'
	| 'trending-tv'
	| 'discover-anime-tv'
	| 'search-dune'
	| 'movie-spirited-away'
	| 'series-cyberpunk-edgerunners'
	| 'season-cyberpunk-edgerunners-1'
	| 'person-denis-villeneuve'
	| 'collection-dune';

/** A recorded response. */
export interface RecordedFixture {
	readonly recordedOn: CalendarDate;
	readonly request: TmdbRequest;
	readonly body: unknown;
}

const fixtureSchema = v.object({
	recordedOn: calendarDateSchema,
	request: v.object({
		path: v.string(),
		parameters: v.exactOptional(v.record(v.string(), v.string()))
	}),
	body: v.unknown()
});

/** The recorded fixture `name`. */
export function recordedFixture(name: RecordedFixtureName): RecordedFixture {
	const text = readFileSync(new URL(`recorded/${name}.json`, import.meta.url), 'utf8');
	const json: unknown = JSON.parse(text);
	return v.parse(fixtureSchema, json);
}
