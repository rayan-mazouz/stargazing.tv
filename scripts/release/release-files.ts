/**
 * What a release holds: the fixed set of package files every release publishes, named from its
 * version (but the AppImages, whose names stay the same), and the documents written from them (the release manifest, the Android feed and
 * electron-updater's feeds). Pure, so the release recipe's documents are tested without a
 * build; `publish.ts` hashes the files and uploads them.
 *
 * The names are those electron-builder and the Android build give the packages
 * (`desktop/electron-builder.config.ts`, `just android-release-apk`), so the release's files are
 * always the same list: a release can't miss one, and the previous release's files are known
 * from its version alone when they are deleted.
 * @module
 */

import { androidFeed, type AndroidFeed } from '@stargazing/releases/android-feed';
import {
	desktopFeeds,
	type DesktopFeed,
	type DesktopFeedFileName,
	type DesktopPackage
} from '@stargazing/releases/desktop-feeds';
import {
	parseReleaseManifest,
	RELEASE_MANIFEST_FORMAT,
	RELEASE_MANIFEST_VERSION,
	type ReleaseBuild,
	type ReleaseManifest
} from '@stargazing/releases/release-manifest';
import type { Version } from '@stargazing/releases/version';

/** Each package file of a release, by its role. */
export const RELEASE_FILE_ROLES = [
	'windowsInstaller',
	'macosDiskImageX64',
	'macosDiskImageArm64',
	'macosZipX64',
	'macosZipArm64',
	'linuxDebX64',
	'linuxDebArm64',
	'linuxRpmX64',
	'linuxRpmArm64',
	'linuxAppImageX64',
	'linuxAppImageArm64',
	'androidApk'
] as const;

/** The role of one package file in a release. */
export type ReleaseFileRole = (typeof RELEASE_FILE_ROLES)[number];

/** A record of one value per role, each made by `value`. */
export function byRole<Value>(
	value: (role: ReleaseFileRole) => Value
): Readonly<Record<ReleaseFileRole, Value>> {
	return {
		windowsInstaller: value('windowsInstaller'),
		macosDiskImageX64: value('macosDiskImageX64'),
		macosDiskImageArm64: value('macosDiskImageArm64'),
		macosZipX64: value('macosZipX64'),
		macosZipArm64: value('macosZipArm64'),
		linuxDebX64: value('linuxDebX64'),
		linuxDebArm64: value('linuxDebArm64'),
		linuxRpmX64: value('linuxRpmX64'),
		linuxRpmArm64: value('linuxRpmArm64'),
		linuxAppImageX64: value('linuxAppImageX64'),
		linuxAppImageArm64: value('linuxAppImageArm64'),
		androidApk: value('androidApk')
	};
}

/** The file name of each package of release `version`. */
export function releaseFileNames(version: Version): Readonly<Record<ReleaseFileRole, string>> {
	const name = `stargazing-${version}`;
	return {
		windowsInstaller: `${name}-windows-setup.exe`,
		macosDiskImageX64: `${name}-macos-x64.dmg`,
		macosDiskImageArm64: `${name}-macos-arm64.dmg`,
		macosZipX64: `${name}-macos-x64.zip`,
		macosZipArm64: `${name}-macos-arm64.zip`,
		linuxDebX64: `${name}-linux-amd64.deb`,
		linuxDebArm64: `${name}-linux-arm64.deb`,
		linuxRpmX64: `${name}-linux-x86_64.rpm`,
		linuxRpmArm64: `${name}-linux-aarch64.rpm`,
		// Without the version: the AppImage updater then replaces the file under the same name.
		linuxAppImageX64: 'stargazing-linux-x86_64.AppImage',
		linuxAppImageArm64: 'stargazing-linux-arm64.AppImage',
		androidApk: `${name}.apk`
	};
}

/** A package file as the recipe measured it: its size and digests. */
export interface MeasuredFile {
	readonly file: string;
	readonly size: number;
	/** SHA-256, lower-case hex: the manifest's and the Android feed's. */
	readonly sha256: string;
	/** SHA-512, base64: electron-updater's. */
	readonly sha512: string;
}

/** The builds the release manifest lists (every package but the macOS zips, only the updater's). */
const MANIFEST_BUILDS: readonly (readonly [
	ReleaseFileRole,
	Pick<ReleaseBuild, 'platform' | 'architecture' | 'kind'>
])[] = [
	['windowsInstaller', { platform: 'windows', architecture: 'universal', kind: 'installer' }],
	['macosDiskImageArm64', { platform: 'macos', architecture: 'arm64', kind: 'installer' }],
	['macosDiskImageX64', { platform: 'macos', architecture: 'x64', kind: 'installer' }],
	['linuxDebX64', { platform: 'linux', architecture: 'x64', kind: 'deb' }],
	['linuxRpmX64', { platform: 'linux', architecture: 'x64', kind: 'rpm' }],
	['linuxAppImageX64', { platform: 'linux', architecture: 'x64', kind: 'appimage' }],
	['linuxDebArm64', { platform: 'linux', architecture: 'arm64', kind: 'deb' }],
	['linuxRpmArm64', { platform: 'linux', architecture: 'arm64', kind: 'rpm' }],
	['linuxAppImageArm64', { platform: 'linux', architecture: 'arm64', kind: 'appimage' }],
	['androidApk', { platform: 'android', architecture: 'universal', kind: 'apk' }]
];

/** The documents a release publishes beside its files, in the app path's folder. */
export interface ReleaseDocuments {
	readonly manifest: ReleaseManifest;
	readonly androidFeed: AndroidFeed;
	readonly desktopFeeds: Readonly<Record<DesktopFeedFileName, DesktopFeed>>;
}

function desktopPackage(file: MeasuredFile): DesktopPackage {
	return { file: file.file, size: file.size, sha512: file.sha512 };
}

/**
 * The documents of release `version`, from its measured files, for the app path's folder at `base`,
 * published at `releaseDate` (ISO 8601, UTC). The manifest is validated as the website will read
 * it.
 *
 * @throws {Error} When the manifest doesn't validate: a bug, since every name is the recipe's.
 */
export function releaseDocuments(
	version: Version,
	base: string,
	files: Readonly<Record<ReleaseFileRole, MeasuredFile>>,
	releaseDate: string
): ReleaseDocuments {
	const manifest = parseReleaseManifest({
		format: RELEASE_MANIFEST_FORMAT,
		version: RELEASE_MANIFEST_VERSION,
		release: version,
		builds: MANIFEST_BUILDS.map(([role, build]) => ({
			...build,
			file: files[role].file,
			size: files[role].size,
			sha256: files[role].sha256
		}))
	});
	if (!manifest.ok) throw new Error(manifest.error);
	return {
		manifest: manifest.value,
		androidFeed: androidFeed(base, version, files.androidApk),
		desktopFeeds: desktopFeeds(version, releaseDate, {
			windowsInstaller: desktopPackage(files.windowsInstaller),
			macosZip: {
				x64: desktopPackage(files.macosZipX64),
				arm64: desktopPackage(files.macosZipArm64)
			},
			linux: {
				x64: {
					deb: desktopPackage(files.linuxDebX64),
					rpm: desktopPackage(files.linuxRpmX64),
					appImage: desktopPackage(files.linuxAppImageX64)
				},
				arm64: {
					deb: desktopPackage(files.linuxDebArm64),
					rpm: desktopPackage(files.linuxRpmArm64),
					appImage: desktopPackage(files.linuxAppImageArm64)
				}
			}
		})
	};
}
