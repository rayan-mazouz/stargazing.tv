/**
 * Tests of how the download pages present a release: each platform's builds in order, the name
 * of each build, and sizes (in English, the locale outside a page).
 * @module
 */

import { describe, expect, it } from 'vitest';
import { parseReleaseManifest, type ReleaseManifest } from '#lib/releases/release-manifest.ts';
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
		expect(buildsFor(fixture(), 'windows').map((build) => build.file)).toEqual([
			'stargazing-1.4.0-windows-setup.exe',
			'stargazing-1.4.0-windows-x64-portable.exe',
			'stargazing-1.4.0-windows-arm64-portable.exe'
		]);
		expect(buildsFor(fixture(), 'linux').map((build) => build.kind)).toEqual(['deb', 'appimage']);
	});
});

describe('buildLabel', () => {
	it('names the kind and the architecture as each platform calls them', () => {
		expect(buildsFor(fixture(), 'windows').map(buildLabel)).toEqual([
			'Installer, x64 and ARM64',
			'Portable, x64',
			'Portable, ARM64'
		]);
		expect(buildsFor(fixture(), 'macos').map(buildLabel)).toEqual([
			'Disk image, Apple silicon',
			'App in a .zip, Intel'
		]);
		expect(buildsFor(fixture(), 'linux').map(buildLabel)).toEqual([
			'Debian and Ubuntu (.deb), x64',
			'AppImage, any distribution, x64'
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
