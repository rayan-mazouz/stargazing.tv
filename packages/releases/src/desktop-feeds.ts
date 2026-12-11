/**
 * electron-updater's feeds, as the release recipe writes them in the app path's folder of the
 * download bucket (`app-path.ts`), where electron-updater's generic provider reads them:
 * `latest.yml` (the Windows installer), `latest-mac.yml` (the macOS zips of both architectures,
 * which only the updater downloads), `latest-linux.yml` and `latest-linux-arm64.yml` (each
 * architecture's `.deb`, `.rpm` and AppImage; the updater picks the file by its extension, for
 * the kind it was installed as). Each names only the latest release, so an app any number of
 * versions behind updates straight to it.
 *
 * Every file's URL is relative to the feed, in the release's folder (`{version}/{file}`),
 * and carries the SHA-512 electron-updater checks before installing. The feeds are written as
 * JSON, which is YAML too: no YAML writer is needed, and JSON's quoting is exact.
 * @module
 */

import type { Version } from './version.ts';

/** A desktop package of the release: its file name, size and SHA-512 (base64, as electron-updater reads it). */
export interface DesktopPackage {
	readonly file: string;
	readonly size: number;
	readonly sha512: string;
}

/** One architecture's Linux packages, one of each kind. */
export interface LinuxPackages {
	readonly deb: DesktopPackage;
	readonly rpm: DesktopPackage;
	readonly appImage: DesktopPackage;
}

/** The packages each feed lists, by the platform and architecture it serves. */
export interface DesktopPackages {
	readonly windowsInstaller: DesktopPackage;
	readonly macosZip: { readonly x64: DesktopPackage; readonly arm64: DesktopPackage };
	readonly linux: {
		readonly x64: LinuxPackages;
		readonly arm64: LinuxPackages;
	};
}

/** One feed's content, as electron-updater's `UpdateInfo` reads it. */
export interface DesktopFeed {
	readonly version: Version;
	readonly files: readonly {
		readonly url: string;
		readonly sha512: string;
		readonly size: number;
	}[];
	/** The first file again, for the fields older updaters read. */
	readonly path: string;
	readonly sha512: string;
	readonly releaseDate: string;
}

/** The feeds' file names, in the app path's folder. */
export const DESKTOP_FEED_FILE_NAMES = [
	'latest.yml',
	'latest-mac.yml',
	'latest-linux.yml',
	'latest-linux-arm64.yml'
] as const;

/** A feed's file name. */
export type DesktopFeedFileName = (typeof DESKTOP_FEED_FILE_NAMES)[number];

function feed(
	version: Version,
	releaseDate: string,
	packages: readonly [DesktopPackage, ...DesktopPackage[]]
): DesktopFeed {
	const files = packages.map((desktopPackage) => ({
		url: `${version}/${desktopPackage.file}`,
		sha512: desktopPackage.sha512,
		size: desktopPackage.size
	}));
	const [first] = packages;
	return { version, files, path: `${version}/${first.file}`, sha512: first.sha512, releaseDate };
}

function linuxFiles(packages: LinuxPackages): readonly [DesktopPackage, ...DesktopPackage[]] {
	return [packages.deb, packages.rpm, packages.appImage];
}

/** Every feed of release `version`, published at `releaseDate` (ISO 8601, UTC), by file name. */
export function desktopFeeds(
	version: Version,
	releaseDate: string,
	packages: DesktopPackages
): Readonly<Record<DesktopFeedFileName, DesktopFeed>> {
	const { linux } = packages;
	return {
		'latest.yml': feed(version, releaseDate, [packages.windowsInstaller]),
		'latest-mac.yml': feed(version, releaseDate, [packages.macosZip.arm64, packages.macosZip.x64]),
		'latest-linux.yml': feed(version, releaseDate, linuxFiles(linux.x64)),
		'latest-linux-arm64.yml': feed(version, releaseDate, linuxFiles(linux.arm64))
	};
}

/** A feed's text: JSON (valid YAML), indented with spaces, as YAML requires. */
export function desktopFeedText(desktopFeed: DesktopFeed): string {
	return `${JSON.stringify(desktopFeed, null, 2)}\n`;
}
