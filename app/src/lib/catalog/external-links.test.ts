/**
 * Tests of external links: ids validated per site, URLs built on each site's origin.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { externalIdsSchema, personLinks } from './external-links.ts';

describe('personLinks', () => {
	it('lists each valid profile', () => {
		const ids = v.parse(externalIdsSchema, {
			instagram_id: 'robertdowneyjr',
			twitter_id: 'RobertDowneyJr',
			facebook_id: 'robertdowneyjr',
			tiktok_id: 'rdj.official',
			wikidata_id: 'Q165219'
		});
		expect(personLinks(ids)).toEqual([
			{ site: 'instagram', url: 'https://www.instagram.com/robertdowneyjr/' },
			{ site: 'x', url: 'https://x.com/RobertDowneyJr' },
			{ site: 'facebook', url: 'https://www.facebook.com/robertdowneyjr' },
			{ site: 'tiktok', url: 'https://www.tiktok.com/@rdj.official' }
		]);
	});

	it('skips empty, missing and malformed ids', () => {
		const ids = v.parse(externalIdsSchema, {
			instagram_id: '',
			twitter_id: 'name/with/slashes',
			facebook_id: 'pages/x?y=1',
			tiktok_id: '@handle'
		});
		expect(personLinks(ids)).toEqual([]);
		expect(personLinks(undefined)).toEqual([]);
	});
});
