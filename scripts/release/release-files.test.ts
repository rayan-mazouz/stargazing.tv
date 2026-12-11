/**
 * Tests of a release's files and documents: the names of every package, and the manifest and
 * feeds written from them.
 * @module
 */

import { parseVersion, type Version } from '@stargazing/releases/version';
import { describe, expect, it } from 'vitest';
import { byRole, releaseDocuments, releaseFileNames, type MeasuredFile } from './release-files.ts';

const BASE = 'https://download.stargazing.tv/0123456789abcdef0123456789abcdef';

function version(text: string): Version {
	const parsed = parseVersion(text);
	if (parsed === undefined) throw new Error(`not a version: ${text}`);
	return parsed;
}

const names = releaseFileNames(version('1.4.2'));

/** Every package of 1.4.2, each with a size and digests of its own. */
const files = byRole((role): MeasuredFile => ({
	file: names[role],
	size: names[role].length,
	sha256: names[role].length.toString(16).padStart(64, '0'),
	sha512: `${role}==`
}));

const documents = releaseDocuments(version('1.4.2'), BASE, files, '2026-12-09T10:00:00.000Z');

describe('releaseFileNames', () => {
	it('names every package as electron-builder and the Android build do', () => {
		expect(Object.values(names)).toEqual([
			'stargazing-1.4.2-windows-setup.exe',
			'stargazing-1.4.2-macos-x64.dmg',
			'stargazing-1.4.2-macos-arm64.dmg',
			'stargazing-1.4.2-macos-x64.zip',
			'stargazing-1.4.2-macos-arm64.zip',
			'stargazing-1.4.2-linux-amd64.deb',
			'stargazing-1.4.2-linux-arm64.deb',
			'stargazing-1.4.2-linux-x86_64.rpm',
			'stargazing-1.4.2-linux-aarch64.rpm',
			'stargazing-linux-x86_64.AppImage',
			'stargazing-linux-arm64.AppImage',
			'stargazing-1.4.2.apk'
		]);
	});
});

describe('releaseDocuments', () => {
	it('lists every package in the manifest but the zips only the macOS updater reads', () => {
		expect(documents.manifest.release).toBe('1.4.2');
		expect(documents.manifest.builds.map((build) => build.file)).toEqual([
			'stargazing-1.4.2-windows-setup.exe',
			'stargazing-1.4.2-macos-arm64.dmg',
			'stargazing-1.4.2-macos-x64.dmg',
			'stargazing-1.4.2-linux-amd64.deb',
			'stargazing-1.4.2-linux-x86_64.rpm',
			'stargazing-linux-x86_64.AppImage',
			'stargazing-1.4.2-linux-arm64.deb',
			'stargazing-1.4.2-linux-aarch64.rpm',
			'stargazing-linux-arm64.AppImage',
			'stargazing-1.4.2.apk'
		]);
		expect(documents.manifest.builds[0]).toEqual({
			platform: 'windows',
			architecture: 'universal',
			kind: 'installer',
			file: 'stargazing-1.4.2-windows-setup.exe',
			size: 34,
			sha256: '0000000000000000000000000000000000000000000000000000000000000022'
		});
	});

	it('points the Android feed at the APK in the release folder', () => {
		expect(documents.androidFeed).toEqual({
			format: 'stargazing-android-update',
			version: 0,
			versionCode: 1_004_002,
			versionName: '1.4.2',
			url: `${BASE}/1.4.2/stargazing-1.4.2.apk`,
			size: 20,
			sha256: '0000000000000000000000000000000000000000000000000000000000000014'
		});
	});

	it("gives each desktop feed its packages' SHA-512", () => {
		expect(documents.desktopFeeds['latest.yml'].files).toEqual([
			{ url: '1.4.2/stargazing-1.4.2-windows-setup.exe', sha512: 'windowsInstaller==', size: 34 }
		]);
		expect(documents.desktopFeeds['latest-mac.yml'].files.map((file) => file.sha512)).toEqual([
			'macosZipArm64==',
			'macosZipX64=='
		]);
		expect(
			documents.desktopFeeds['latest-linux-arm64.yml'].files.map((file) => file.sha512)
		).toEqual(['linuxDebArm64==', 'linuxRpmArm64==', 'linuxAppImageArm64==']);
		expect(documents.desktopFeeds['latest-linux.yml'].files).toEqual([
			{ url: '1.4.2/stargazing-1.4.2-linux-amd64.deb', sha512: 'linuxDebX64==', size: 32 },
			{ url: '1.4.2/stargazing-1.4.2-linux-x86_64.rpm', sha512: 'linuxRpmX64==', size: 33 },
			{
				url: '1.4.2/stargazing-linux-x86_64.AppImage',
				sha512: 'linuxAppImageX64==',
				size: 32
			}
		]);
	});
});
