/**
 * Tests of the generated `_redirects`: the short links before and after the first release, and
 * the invite pages' rules.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { releasesRepositorySchema } from '#lib/configuration/website-configuration.ts';
import { parseReleaseManifest, type ReleaseManifest } from './release-manifest.ts';
import releaseFixture from '../../../tests/fixtures/release.json';
import { redirectsFile } from './redirects.ts';

const repository = v.parse(releasesRepositorySchema, 'rayan-mazouz/stargazing.tv-releases');
const releases = 'https://github.com/rayan-mazouz/stargazing.tv-releases/releases/download/v1.4.0';

function fixture(): ReleaseManifest {
	const result = parseReleaseManifest(releaseFixture);
	if (!result.ok) throw new Error(result.error);
	return result.value;
}

describe('redirectsFile', () => {
	it('sends the short links to the latest builds, or to their platform on the download page', () => {
		expect(redirectsFile(fixture(), repository)).toBe(
			[
				'# Generated when the website is built (src/lib/releases/redirects.ts).',
				`/apk ${releases}/stargazing-1.4.0.apk 302`,
				`/android ${releases}/stargazing-1.4.0.apk 302`,
				`/windows ${releases}/stargazing-1.4.0-windows-setup.exe 302`,
				'/mac /download#macos 302',
				'/linux /download#linux 302',
				'/together/* /invite 200',
				'/fr/together/* /invite 200',
				''
			].join('\n')
		);
	});

	it('opens the download page from every short link before the first release', () => {
		expect(redirectsFile(undefined, repository)).toBe(
			[
				'# Generated when the website is built (src/lib/releases/redirects.ts).',
				'/apk /download 302',
				'/android /download 302',
				'/windows /download 302',
				'/mac /download 302',
				'/linux /download 302',
				'/together/* /invite 200',
				'/fr/together/* /invite 200',
				''
			].join('\n')
		);
	});

	it('opens the download page for a platform the release has no build of', () => {
		const release = fixture();
		const withoutAndroid = {
			...release,
			builds: release.builds.filter((build) => build.platform !== 'android')
		};
		expect(redirectsFile(withoutAndroid, repository)).toContain('/apk /download 302\n');
	});
});
