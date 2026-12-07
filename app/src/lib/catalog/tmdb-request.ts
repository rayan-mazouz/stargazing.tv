/**
 * Requests to TMDB's API as data: a path and its parameters, turned into a URL carrying the API
 * key and the language, and into a cache key. Only the catalog builds them, from validated ids
 * and fixed values, so no text from outside ever reaches a path.
 * @module
 */

import type { TmdbApiKey } from '#lib/configuration/public-configuration.ts';
import { TMDB_API_ORIGIN } from './tmdb-origins.ts';

/** The language of every request: the interface ships in English only. */
export const TMDB_LANGUAGE = 'en-US';

/** A request to TMDB's API (version 3). */
export interface TmdbRequest {
	/** The path under `/3`, such as `/movie/129`. */
	readonly path: string;
	/** The query parameters, besides the API key and the language every request carries. */
	readonly parameters?: Readonly<Record<string, string>>;
}

/**
 * The request's query parameters in a stable order (by name), so equal requests have equal URLs
 * and cache keys however their parameters were written.
 */
function sortedParameters(request: TmdbRequest): URLSearchParams {
	const parameters = new URLSearchParams(request.parameters);
	parameters.delete('api_key');
	parameters.set('language', TMDB_LANGUAGE);
	parameters.sort();
	return parameters;
}

/**
 * What identifies `request` in the cache and among requests in flight: its path and sorted
 * parameters, without the API key.
 *
 * @example
 * requestKey({ path: '/movie/129', parameters: { page: '2', a: 'b' } });
 * // '/movie/129?a=b&language=en-US&page=2'
 */
export function requestKey(request: TmdbRequest): string {
	return `${request.path}?${sortedParameters(request).toString()}`;
}

/**
 * The URL of `request`, carrying `apiKey` as the `api_key` parameter (a query parameter, unlike
 * an `Authorization` header, makes no CORS preflight).
 *
 * @example
 * tmdbUrl({ path: '/movie/129' }, apiKey).href;
 * // 'https://api.themoviedb.org/3/movie/129?api_key=…&language=en-US'
 */
export function tmdbUrl(request: TmdbRequest, apiKey: TmdbApiKey): URL {
	const parameters = sortedParameters(request);
	const url = new URL(`/3${request.path}`, TMDB_API_ORIGIN);
	url.search = `api_key=${apiKey}&${parameters.toString()}`;
	return url;
}
