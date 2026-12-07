/**
 * Tests of download links: on GitHub, under the release's tag, in the configured repository.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { releasesRepositorySchema } from '#lib/configuration/website-configuration.ts';
import { downloadUrl, releaseTag } from './download-url.ts';

const repository = v.parse(releasesRepositorySchema, 'rayan-mazouz/stargazing.tv-releases');

describe('releaseTag', () => {
	it('puts a v before the version', () => {
		expect(releaseTag('1.4.0')).toBe('v1.4.0');
	});
});

describe('downloadUrl', () => {
	it('points at the release asset', () => {
		expect(downloadUrl(repository, '1.4.0', 'stargazing-1.4.0-linux-x86_64.AppImage')).toBe(
			'https://github.com/rayan-mazouz/stargazing.tv-releases/releases/download/v1.4.0/stargazing-1.4.0-linux-x86_64.AppImage'
		);
	});

	it('keeps a file name from leaving the release', () => {
		expect(downloadUrl(repository, '1.4.0', '../../evil')).toBe(
			'https://github.com/rayan-mazouz/stargazing.tv-releases/releases/download/v1.4.0/..%2F..%2Fevil'
		);
	});
});
