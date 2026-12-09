/**
 * Tests of the public configuration's validation: which origins are allowed, and how a bad
 * configuration stops the build.
 * @module
 */

import { describe, expect, it } from 'vitest';
import * as v from 'valibot';
import {
	isAllowedOrigin,
	isDownloadOrigin,
	parsePublicConfiguration,
	tmdbApiKeySchema
} from './public-configuration.ts';

describe('isAllowedOrigin', () => {
	it.each([
		'https://stargazing.tv',
		'https://api.stargazing.tv',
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

describe('isDownloadOrigin', () => {
	it('allows an origin over HTTPS', () => {
		expect(isDownloadOrigin('https://download.stargazing.tv')).toBe(true);
	});

	it.each([
		['plain HTTP, even on loopback', 'http://localhost:8080'],
		['a path', 'https://download.stargazing.tv/1.4.2'],
		['a trailing slash', 'https://download.stargazing.tv/']
	])('refuses %s', (_reason, origin) => {
		expect(isDownloadOrigin(origin)).toBe(false);
	});
});

describe('tmdbApiKeySchema', () => {
	it('allows 32 lower-case hexadecimal characters', () => {
		expect(v.is(tmdbApiKeySchema, '40548fec846a240b4f0b71fdaa210a20')).toBe(true);
	});

	it.each([
		['upper-case characters', '40548FEC846A240B4F0B71FDAA210A20'],
		['a short key', '40548fec846a240b4f0b71fdaa210a2'],
		['a long key', '40548fec846a240b4f0b71fdaa210a200'],
		['a non-hexadecimal character', '40548fec846a240b4f0b71fdaa210a2g'],
		['a read access token', 'eyJhbGciOiJIUzI1NiJ9.e30.signature'],
		['an empty string', '']
	])('refuses %s', (_reason, key) => {
		expect(v.is(tmdbApiKeySchema, key)).toBe(false);
	});
});

describe('parsePublicConfiguration', () => {
	it("reads the backend's origin", () => {
		expect(
			parsePublicConfiguration({ PUBLIC_BACKEND_ORIGIN: 'https://api.stargazing.tv' })
		).toEqual({ backendOrigin: 'https://api.stargazing.tv' });
	});

	it('names every missing or invalid variable', () => {
		expect(() =>
			parsePublicConfiguration({ PUBLIC_BACKEND_ORIGIN: 'https://api.stargazing.tv/' })
		).toThrow(/PUBLIC_BACKEND_ORIGIN/);
	});
});
