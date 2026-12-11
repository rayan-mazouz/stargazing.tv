/**
 * Tests of how the download pages present a release: each platform's builds in order, the name
 * of each build, and sizes (in English, the locale outside a page).
 * @module
 */

import { describe, expect, it } from 'vitest';
import { parseReleaseManifest, type ReleaseManifest } from '@stargazing/releases/release-manifest';
import releaseFixture from '../../../tests/fixtures/release.json';
import { buildLabel, buildsFor, formatSize, PLATFORMS } from './release-builds.ts';

function fixture(): ReleaseManifest {
	const result = parseReleaseManifest(releaseFixture);
	if (!result.ok) throw new Error(result.error);
	return result.value;
}

describe('PLATFORMS', () => {
	it('lists the desktops, then Android', () => {
		expect(PLATFORMS).toEqual(['windows', 'macos', 'linux', 'android']);
	});
});

describe('buildsFor', () => {
	it('orders a platform by kind, then by architecture, the most common first', () => {
		expect(buildsFor(fixture(), 'macos').map((build) => build.file)).toEqual([
			'stargazing-1.4.0-macos-x64.dmg',
			'stargazing-1.4.0-macos-arm64.dmg'
		]);
		expect(buildsFor(fixture(), 'linux').map((build) => build.file)).toEqual([
			'stargazing-1.4.0-linux-amd64.deb',
			'stargazing-1.4.0-linux-aarch64.rpm',
			'stargazing-linux-x86_64.AppImage'
		]);
	});
});

describe('buildLabel', () => {
	it('names the kind and the architecture as each platform calls them, the kind alone for a build of every device', () => {
		expect(buildsFor(fixture(), 'windows').map(buildLabel)).toEqual(['Installer']);
		expect(buildsFor(fixture(), 'macos').map(buildLabel)).toEqual([
			'Disk image, Intel',
			'Disk image, Apple silicon'
		]);
		expect(buildsFor(fixture(), 'linux').map(buildLabel)).toEqual([
			'Debian and Ubuntu (.deb), x64',
			'Fedora and openSUSE (.rpm), ARM64',
			'Any distribution (AppImage), x64'
		]);
		expect(buildsFor(fixture(), 'android').map(buildLabel)).toEqual(['APK']);
	});
});

describe('formatSize', () => {
	it('says megabytes, with one decimal at most', () => {
		expect(formatSize(92_345_678)).toBe('92.3 MB');
		expect(formatSize(12_000_000)).toBe('12 MB');
	});
});
