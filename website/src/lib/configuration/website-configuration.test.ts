/**
 * Tests of the website's configuration schemas: its origin and the download origin.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isDownloadOrigin, isWebsiteOrigin } from './website-configuration.ts';

describe('isWebsiteOrigin', () => {
	it.each(['https://stargazing.tv', 'https://example.com:8443', 'http://localhost:5174'])(
		'allows %s',
		(origin) => {
			expect(isWebsiteOrigin(origin)).toBe(true);
		}
	);

	it.each([
		['a trailing slash', 'https://stargazing.tv/'],
		['a path', 'https://stargazing.tv/fr'],
		['plain HTTP off localhost', 'http://stargazing.tv'],
		['credentials', 'https://user@stargazing.tv'],
		['no scheme', 'stargazing.tv'],
		['an empty string', '']
	])('refuses %s', (_reason, origin) => {
		expect(isWebsiteOrigin(origin)).toBe(false);
	});
});

describe('isDownloadOrigin', () => {
	it.each(['https://download.stargazing.tv', 'https://example.com:8443'])('allows %s', (origin) => {
		expect(isDownloadOrigin(origin)).toBe(true);
	});

	it.each([
		['a trailing slash', 'https://download.stargazing.tv/'],
		['a path', 'https://download.stargazing.tv/1.4.0'],
		['plain HTTP', 'http://download.stargazing.tv'],
		['plain HTTP on localhost', 'http://localhost:8080'],
		['credentials', 'https://user@download.stargazing.tv'],
		['no scheme', 'download.stargazing.tv'],
		['an empty string', '']
	])('refuses %s', (_reason, origin) => {
		expect(isDownloadOrigin(origin)).toBe(false);
	});
});
