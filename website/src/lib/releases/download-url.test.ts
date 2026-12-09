/**
 * Tests of download links: in the download bucket, under the release's version.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { downloadOriginSchema } from '#lib/configuration/website-configuration.ts';
import { downloadUrl } from './download-url.ts';

const origin = v.parse(downloadOriginSchema, 'https://download.stargazing.tv');

describe('downloadUrl', () => {
	it("points at the build in its release's folder", () => {
		expect(downloadUrl(origin, '1.4.0', 'stargazing-1.4.0-linux-x86_64.rpm')).toBe(
			'https://download.stargazing.tv/1.4.0/stargazing-1.4.0-linux-x86_64.rpm'
		);
	});

	it('keeps a file name from leaving the release', () => {
		expect(downloadUrl(origin, '1.4.0', '../../evil')).toBe(
			'https://download.stargazing.tv/1.4.0/..%2F..%2Fevil'
		);
	});
});
