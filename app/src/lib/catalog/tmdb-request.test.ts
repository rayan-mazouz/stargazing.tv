/**
 * Tests of TMDB request URLs and cache keys.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { tmdbApiKeySchema } from '#lib/configuration/public-configuration.ts';
import { requestKey, tmdbUrl } from './tmdb-request.ts';

const apiKey = v.parse(tmdbApiKeySchema, '0123456789abcdef0123456789abcdef');

describe('requestKey', () => {
	it('sorts the parameters and adds the language, without the key', () => {
		expect(requestKey({ path: '/movie/129', parameters: { page: '2', a: 'b' } })).toBe(
			'/movie/129?a=b&language=en-US&page=2'
		);
		expect(requestKey({ path: '/movie/129', parameters: { a: 'b', page: '2' } })).toBe(
			requestKey({ path: '/movie/129', parameters: { page: '2', a: 'b' } })
		);
	});
});

describe('tmdbUrl', () => {
	it('builds the URL under /3 with the key, the language and encoded parameters', () => {
		expect(tmdbUrl({ path: '/search/multi', parameters: { query: 'a&b c' } }, apiKey).href).toBe(
			'https://api.themoviedb.org/3/search/multi?api_key=0123456789abcdef0123456789abcdef&language=en-US&query=a%26b+c'
		);
	});

	it('lets no parameter replace the key or the language', () => {
		const url = tmdbUrl(
			{ path: '/movie/1', parameters: { language: 'fr-FR', api_key: 'another' } },
			apiKey
		);
		expect(url.searchParams.getAll('language')).toEqual(['en-US']);
		expect(url.searchParams.getAll('api_key')).toEqual([apiKey]);
	});
});
