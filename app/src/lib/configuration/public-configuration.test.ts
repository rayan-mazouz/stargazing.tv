/**
 * Tests of the public configuration's validation: which origins are allowed, and how a bad
 * configuration stops the build.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isAllowedOrigin, parsePublicConfiguration } from './public-configuration.ts';

describe('isAllowedOrigin', () => {
	it.each([
		'https://stargazing.tv',
		'https://api.streamx.qzz.io',
		'https://example.com:8443',
		'http://localhost:5173',
		'http://127.0.0.1:8787'
	])('allows %s', (origin) => {
		expect(isAllowedOrigin(origin)).toBe(true);
	});

	it.each([
		['a trailing slash', 'https://stargazing.tv/'],
		['a path', 'https://stargazing.tv/app'],
		['a query', 'https://stargazing.tv?x=1'],
		['plain HTTP off loopback', 'http://stargazing.tv'],
		['another scheme', 'ftp://stargazing.tv'],
		['credentials', 'https://user@stargazing.tv'],
		['an upper-case host', 'https://Stargazing.tv'],
		['no scheme', 'stargazing.tv'],
		['a host without a dot', 'https://intranet'],
		['an IPv6 loopback', 'http://[::1]:8787'],
		['an empty string', '']
	])('refuses %s', (_reason, origin) => {
		expect(isAllowedOrigin(origin)).toBe(false);
	});
});

describe('parsePublicConfiguration', () => {
	it('reads the three origins', () => {
		expect(
			parsePublicConfiguration({
				PUBLIC_WEBSITE_ORIGIN: 'https://stargazing.tv',
				PUBLIC_STREAMX_API_BASE: 'https://api.streamx.qzz.io',
				PUBLIC_BACKEND_ORIGIN: 'https://api.stargazing.tv'
			})
		).toEqual({
			websiteOrigin: 'https://stargazing.tv',
			streamxApiBase: 'https://api.streamx.qzz.io',
			backendOrigin: 'https://api.stargazing.tv'
		});
	});

	it('names every missing or invalid variable', () => {
		expect(() =>
			parsePublicConfiguration({
				PUBLIC_WEBSITE_ORIGIN: 'https://stargazing.tv/',
				PUBLIC_STREAMX_API_BASE: 'https://api.streamx.qzz.io'
			})
		).toThrow(/PUBLIC_WEBSITE_ORIGIN[\s\S]*PUBLIC_BACKEND_ORIGIN/);
	});
});
