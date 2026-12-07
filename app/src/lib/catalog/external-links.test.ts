/**
 * Tests of external links: ids validated per site, URLs built on each site's origin.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { externalIdsSchema, imdbLink, personLinks } from './external-links.ts';

describe('imdbLink', () => {
	it('links a title and a person', () => {
		expect(imdbLink('tt0245429', 'title')).toEqual({
			site: 'imdb',
			url: 'https://www.imdb.com/title/tt0245429/'
		});
		expect(imdbLink('nm0898288', 'person')).toEqual({
			site: 'imdb',
			url: 'https://www.imdb.com/name/nm0898288/'
		});
	});

	it.each([
		['a person id for a title', 'nm0898288', 'title'],
		['a title id for a person', 'tt0245429', 'person'],
		['a path', 'tt0245429/../../evil', 'title'],
		['a URL', 'https://evil.example', 'title'],
		['nothing', undefined, 'title']
	] as const)('refuses %s', (_case, id, kind) => {
		expect(imdbLink(id, kind)).toBeUndefined();
	});
});

describe('personLinks', () => {
	it('lists IMDb, then each valid profile', () => {
		const ids = v.parse(externalIdsSchema, {
			imdb_id: 'nm0000375',
			instagram_id: 'robertdowneyjr',
			twitter_id: 'RobertDowneyJr',
			facebook_id: 'robertdowneyjr',
			tiktok_id: 'rdj.official',
			wikidata_id: 'Q165219'
		});
		expect(personLinks(ids)).toEqual([
			{ site: 'imdb', url: 'https://www.imdb.com/name/nm0000375/' },
			{ site: 'instagram', url: 'https://www.instagram.com/robertdowneyjr/' },
			{ site: 'x', url: 'https://x.com/RobertDowneyJr' },
			{ site: 'facebook', url: 'https://www.facebook.com/robertdowneyjr' },
			{ site: 'tiktok', url: 'https://www.tiktok.com/@rdj.official' }
		]);
	});

	it('skips empty, missing and malformed ids', () => {
		const ids = v.parse(externalIdsSchema, {
			imdb_id: null,
			instagram_id: '',
			twitter_id: 'name/with/slashes',
			facebook_id: 'pages/x?y=1',
			tiktok_id: '@handle'
		});
		expect(personLinks(ids)).toEqual([]);
		expect(personLinks(undefined)).toEqual([]);
	});
});
