/**
 * Tests of which releases' files outlive a release: the one it replaced and every version a feed
 * named are kept, whatever other version folders the bucket holds.
 * @module
 */

import type { Published } from '@stargazing/releases/published-release';
import type { ReleaseManifest } from '@stargazing/releases/release-manifest';
import { parseVersion, type Version } from '@stargazing/releases/version';
import { describe, expect, it } from 'vitest';
import {
	keptVersionsText,
	keysToDelete,
	parseKeptVersions,
	replacedVersions
} from './kept-releases.ts';

function version(text: string): Version {
	const parsed = parseVersion(text);
	if (parsed === undefined) throw new Error(`not a version: ${text}`);
	return parsed;
}

/** What the bucket published: `release.json` naming `release`, and the feeds naming `feeds`. */
function published(release: string | undefined, feeds: readonly string[]): Published {
	const manifest: ReleaseManifest | undefined =
		release === undefined
			? undefined
			: { format: 'stargazing-release', version: 0, release: version(release), builds: [] };
	return { manifest, feeds: feeds.map(version), highest: undefined };
}

const PATH = '0123456789abcdef0123456789abcdef';

describe('replacedVersions', () => {
	it('keeps the release it replaced', () => {
		expect(replacedVersions(version('1.5.0'), published('1.4.0', ['1.4.0']))).toEqual(['1.4.0']);
	});

	it('keeps a version only a feed named, after a release that stopped before its manifest', () => {
		expect(replacedVersions(version('1.5.0'), published('1.4.0', ['1.4.0', '1.4.1']))).toEqual([
			'1.4.0',
			'1.4.1'
		]);
	});

	it('keeps nothing else before the first release', () => {
		expect(replacedVersions(version('1.0.0'), published(undefined, []))).toEqual([]);
	});
});

describe('keptVersionsText and parseKeptVersions', () => {
	it('read back what they wrote', () => {
		for (const versions of [[], [version('1.4.0')], [version('1.4.0'), version('1.4.1')]]) {
			expect(parseKeptVersions(keptVersionsText(versions))).toEqual({ ok: true, value: versions });
		}
		expect(keptVersionsText([version('1.4.0'), version('1.4.1')])).toBe('1.4.0,1.4.1');
	});

	it.each([['1.4'], ['1.4.0,'], ['1.4.0 1.4.1'], ['../1.4.0'], [',']])('refuses %j', (text) => {
		expect(parseKeptVersions(text).ok).toBe(false);
	});
});

describe('keysToDelete', () => {
	const keys = [
		`${PATH}/1.2.0/stargazing-1.2.0.apk`,
		`${PATH}/1.3.0/stargazing-1.3.0.apk`,
		`${PATH}/1.4.0/stargazing-1.4.0.apk`,
		`${PATH}/1.4.0/stargazing-1.4.0-windows-setup.exe`,
		`${PATH}/1.4.1/stargazing-1.4.1.apk`,
		`${PATH}/1.4.2/stargazing-1.4.2.apk`,
		`${PATH}/1.5.0/stargazing-1.5.0.apk`,
		`${PATH}/release.json`,
		`${PATH}/latest.yml`,
		`${PATH}/notes/readme.txt`,
		`invite/abc.json`
	];

	it("deletes every version folder but the release's and the kept ones", () => {
		expect(keysToDelete(keys, PATH, version('1.5.0'), [version('1.4.0')])).toEqual([
			`${PATH}/1.2.0/stargazing-1.2.0.apk`,
			`${PATH}/1.3.0/stargazing-1.3.0.apk`,
			`${PATH}/1.4.1/stargazing-1.4.1.apk`,
			`${PATH}/1.4.2/stargazing-1.4.2.apk`
		]);
	});

	it('keeps the release it replaced even when a failed release left a higher folder below it', () => {
		// 1.4.2's files were uploaded by a release that failed before its feeds: no app knows it, and
		// the highest folder below 1.5.0 is not the release the website listed.
		const deleted = keysToDelete(keys, PATH, version('1.5.0'), [
			version('1.4.0'),
			version('1.4.1')
		]);
		expect(deleted).not.toContain(`${PATH}/1.4.0/stargazing-1.4.0.apk`);
		expect(deleted).not.toContain(`${PATH}/1.4.1/stargazing-1.4.1.apk`);
		expect(deleted).toContain(`${PATH}/1.4.2/stargazing-1.4.2.apk`);
	});

	it('never deletes the documents, other files or keys outside the app path', () => {
		const deleted = keysToDelete(keys, PATH, version('1.5.0'), []);
		for (const key of [`${PATH}/release.json`, `${PATH}/latest.yml`, `${PATH}/notes/readme.txt`]) {
			expect(deleted).not.toContain(key);
		}
		expect(deleted).not.toContain('invite/abc.json');
	});
});
