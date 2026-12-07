/**
 * Tests of the website's configuration schemas: its origin and the releases repository.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { isWebsiteOrigin, releasesRepositorySchema } from './website-configuration.ts';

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

describe('releasesRepositorySchema', () => {
	it('accepts owner/name', () => {
		expect(v.is(releasesRepositorySchema, 'rayan-mazouz/stargazing.tv-releases')).toBe(true);
	});

	it.each(['stargazing', 'owner/name/extra', 'owner/..', '-owner/name', 'owner/na me', ''])(
		'refuses %j',
		(repository) => {
			expect(v.is(releasesRepositorySchema, repository)).toBe(false);
		}
	);
});
