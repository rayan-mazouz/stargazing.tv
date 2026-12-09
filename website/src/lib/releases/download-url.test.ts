/**
 * Tests of the download bucket's addresses: the pointer of an invite code, the release manifest
 * and the builds under the app path, and that no value can lead out of its folder.
 * @module
 */

import { parseAppPath, type AppPath } from '@stargazing/releases/app-path';
import { invitePointerKey } from '@stargazing/releases/invite-pointer';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { downloadOriginSchema } from '#lib/configuration/website-configuration.ts';
import { downloadUrl, invitePointerUrl, releaseManifestUrl } from './download-url.ts';

const origin = v.parse(downloadOriginSchema, 'https://download.stargazing.tv');
const APP_PATH_TEXT = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function appPath(): AppPath {
	const result = parseAppPath(APP_PATH_TEXT);
	if (result === undefined) throw new Error('not an app path');
	return result;
}

describe('invitePointerUrl', () => {
	it("names the pointer after the normalized code's SHA-256", async () => {
		// `printf STARGAZING2026 | sha256sum`
		expect(invitePointerUrl(origin, await invitePointerKey('STARGAZING2026'))).toBe(
			'https://download.stargazing.tv/invite/ed14e6455e47b29a3592161154887ebc915bfe7097bc4eef8436ab1e7d1495e1.json'
		);
	});
});

describe('releaseManifestUrl', () => {
	it('points at the manifest in the app path', () => {
		expect(releaseManifestUrl(origin, appPath())).toBe(
			`https://download.stargazing.tv/${APP_PATH_TEXT}/release.json`
		);
	});
});

describe('downloadUrl', () => {
	it("points at the build in its release's folder, under the app path", () => {
		expect(downloadUrl(origin, appPath(), '1.4.0', 'stargazing-1.4.0-linux-x86_64.rpm')).toBe(
			`https://download.stargazing.tv/${APP_PATH_TEXT}/1.4.0/stargazing-1.4.0-linux-x86_64.rpm`
		);
	});

	it('keeps a file name from leaving the release', () => {
		expect(downloadUrl(origin, appPath(), '1.4.0', '../../evil')).toBe(
			`https://download.stargazing.tv/${APP_PATH_TEXT}/1.4.0/..%2F..%2Fevil`
		);
	});

	it.each(['..', '.', ''])('refuses the segment %j, which URL parsing would resolve', (segment) => {
		expect(() => downloadUrl(origin, appPath(), segment, 'stargazing-1.4.0.apk')).toThrow(
			'Not a path segment'
		);
		expect(() => downloadUrl(origin, appPath(), '1.4.0', segment)).toThrow('Not a path segment');
	});
});
