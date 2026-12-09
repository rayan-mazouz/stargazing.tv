/**
 * Ids from a route's parameters (`/movie/129`, `/series/1399/season/2`, an episode's number in
 * `/watch/series/1399/2/5`): plain digits only, no
 * sign, leading zero, exponent or space, then the id's own schema. The route matchers
 * (`src/params.ts`) use these, so a parameter reaches a `load` function as a branded id, and
 * writing the id back (`String(id)`) gives the same parameter.
 * @module
 */

import * as v from 'valibot';
import {
	episodeNumberSchema,
	seasonNumberSchema,
	tmdbIdSchema,
	type EpisodeNumber,
	type SeasonNumber,
	type TmdbId
} from './ids.ts';

const PLAIN_NUMBER = /^(?:0|[1-9]\d{0,15})$/;

function parsePlain<Output>(
	schema: v.GenericSchema<number, Output>,
	text: string
): Output | undefined {
	if (!PLAIN_NUMBER.test(text)) return undefined;
	const parsed = v.safeParse(schema, Number(text));
	return parsed.success ? parsed.output : undefined;
}

/** The TMDB id `text` writes, or `undefined`. */
export function parseTmdbId(text: string): TmdbId | undefined {
	return parsePlain(tmdbIdSchema, text);
}

/** The season number `text` writes, or `undefined`. */
export function parseSeasonNumber(text: string): SeasonNumber | undefined {
	return parsePlain(seasonNumberSchema, text);
}

/** The episode number `text` writes, or `undefined`. */
export function parseEpisodeNumber(text: string): EpisodeNumber | undefined {
	return parsePlain(episodeNumberSchema, text);
}
