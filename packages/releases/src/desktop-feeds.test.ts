/**
 * Tests of electron-updater's feeds: what each lists, and that their text reads back as written.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { desktopFeeds, desktopFeedText, type DesktopPackage } from './desktop-feeds.ts';
import { parseVersion } from './version.ts';

function desktopPackage(file: string, size: number): DesktopPackage {
	return { file, size, sha512: `${file}+/=` };
}

const version = parseVersion('1.4.2');
if (version === undefined) throw new Error('invalid version');

const feeds = desktopFeeds(version, '2026-12-09T10:00:00.000Z', {
	windowsInstaller: desktopPackage('stargazing-1.4.2-windows-setup.exe', 100),
	macosZip: {
		x64: desktopPackage('stargazing-1.4.2-macos-x64.zip', 201),
		arm64: desktopPackage('stargazing-1.4.2-macos-arm64.zip', 202)
	},
	linux: {
		x64: {
			deb: desktopPackage('stargazing-1.4.2-linux-amd64.deb', 301),
			rpm: desktopPackage('stargazing-1.4.2-linux-x86_64.rpm', 302),
			appImage: desktopPackage('stargazing-linux-x86_64.AppImage', 303)
		},
		arm64: {
			deb: desktopPackage('stargazing-1.4.2-linux-arm64.deb', 401),
			rpm: desktopPackage('stargazing-1.4.2-linux-aarch64.rpm', 402),
			appImage: desktopPackage('stargazing-linux-arm64.AppImage', 403)
		}
	}
});

describe('desktopFeeds', () => {
	it("lists the Windows installer in the release's folder", () => {
		expect(feeds['latest.yml']).toEqual({
			version: '1.4.2',
			files: [
				{
					url: '1.4.2/stargazing-1.4.2-windows-setup.exe',
					sha512: 'stargazing-1.4.2-windows-setup.exe+/=',
					size: 100
				}
			],
			path: '1.4.2/stargazing-1.4.2-windows-setup.exe',
			sha512: 'stargazing-1.4.2-windows-setup.exe+/=',
			releaseDate: '2026-12-09T10:00:00.000Z'
		});
	});

	it("lists both macOS zips, and each architecture's Linux packages of every kind in its own feed", () => {
		const urls = (name: keyof typeof feeds): readonly string[] =>
			feeds[name].files.map((file) => file.url);
		expect(urls('latest-mac.yml')).toEqual([
			'1.4.2/stargazing-1.4.2-macos-arm64.zip',
			'1.4.2/stargazing-1.4.2-macos-x64.zip'
		]);
		expect(urls('latest-linux.yml')).toEqual([
			'1.4.2/stargazing-1.4.2-linux-amd64.deb',
			'1.4.2/stargazing-1.4.2-linux-x86_64.rpm',
			'1.4.2/stargazing-linux-x86_64.AppImage'
		]);
		expect(urls('latest-linux-arm64.yml')).toEqual([
			'1.4.2/stargazing-1.4.2-linux-arm64.deb',
			'1.4.2/stargazing-1.4.2-linux-aarch64.rpm',
			'1.4.2/stargazing-linux-arm64.AppImage'
		]);
	});
});

describe('desktopFeedText', () => {
	it('is JSON indented with spaces only, which YAML reads as the same values', () => {
		const text = desktopFeedText(feeds['latest.yml']);
		expect(text).not.toContain('\t');
		expect(JSON.parse(text)).toEqual(feeds['latest.yml']);
	});
});
