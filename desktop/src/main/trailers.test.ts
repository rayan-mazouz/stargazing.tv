/**
 * Tests of the trailer player's referrer and of the origins whose storage is cleared.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { APP_ORIGIN } from './page-origin.ts';
import { TRAILER_STORAGE_ORIGINS, withWebsiteReferrer } from './trailers.ts';

describe('withWebsiteReferrer', () => {
	it('sends the website as the referrer, whatever the page sent', () => {
		expect(
			withWebsiteReferrer({ Accept: 'text/html', referer: 'app://stargazing/title/movie/550' })
		).toEqual({ Accept: 'text/html', Referer: 'https://stargazing.tv/' });
	});

	it('adds the referrer when the page sent none', () => {
		expect(withWebsiteReferrer({ 'User-Agent': 'Chrome' })).toEqual({
			'User-Agent': 'Chrome',
			Referer: 'https://stargazing.tv/'
		});
	});
});

describe('TRAILER_STORAGE_ORIGINS', () => {
	it("never names the app's own origin", () => {
		expect(TRAILER_STORAGE_ORIGINS).not.toContain(APP_ORIGIN);
		for (const origin of TRAILER_STORAGE_ORIGINS) expect(origin).toMatch(/^https:\/\/[a-z.-]+$/);
	});
});
