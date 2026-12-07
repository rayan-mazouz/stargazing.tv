/**
 * How the download pages present a release: the platforms in the order they are listed, each
 * platform's builds in a stable order, and the words and numbers each build is shown with (its
 * kind and architecture, its size), in the page's language.
 * @module
 */

import { m } from '#lib/i18n/messages/messages.js';
import { getLocale } from '#lib/i18n/messages/runtime.js';
import type {
	Architecture,
	Platform,
	ReleaseBuild,
	ReleaseManifest
} from '#lib/releases/release-manifest.ts';

/** Every platform, in the order the pages list them. */
export const PLATFORMS: readonly Platform[] = ['windows', 'macos', 'linux', 'android'];

/** The order of the kinds of build within a platform: installers first. */
const KIND_ORDER: readonly ReleaseBuild['kind'][] = [
	'installer',
	'portable',
	'deb',
	'rpm',
	'appimage',
	'apk'
];

/** The order of the architectures: the most common first. */
const ARCHITECTURE_ORDER: readonly Architecture[] = ['universal', 'x64', 'arm64'];

/** The builds of `release` for `platform`, by kind, then by architecture. */
export function buildsFor(release: ReleaseManifest, platform: Platform): ReleaseBuild[] {
	return release.builds
		.filter((build) => build.platform === platform)
		.sort(
			(first, second) =>
				KIND_ORDER.indexOf(first.kind) - KIND_ORDER.indexOf(second.kind) ||
				ARCHITECTURE_ORDER.indexOf(first.architecture) -
					ARCHITECTURE_ORDER.indexOf(second.architecture)
		);
}

/** A platform's name. */
export function platformName(platform: Platform): string {
	switch (platform) {
		case 'windows':
			return m.platform_windows();
		case 'macos':
			return m.platform_macos();
		case 'linux':
			return m.platform_linux();
		case 'android':
			return m.platform_android();
		default: {
			const unknown: never = platform;
			return unknown;
		}
	}
}

/** What a platform needs. */
export function platformRequirements(platform: Platform): string {
	switch (platform) {
		case 'windows':
			return m.requirements_windows();
		case 'macos':
			return m.requirements_macos();
		case 'linux':
			return m.requirements_linux();
		case 'android':
			return m.requirements_android();
		default: {
			const unknown: never = platform;
			return unknown;
		}
	}
}

/** The name of a build's kind: what sort of file it is. */
function kindName(build: ReleaseBuild): string {
	switch (build.kind) {
		case 'installer':
			return build.platform === 'macos' ? m.kind_dmg() : m.kind_installer();
		case 'portable':
			return build.platform === 'macos' ? m.kind_zip() : m.kind_portable();
		case 'deb':
			return m.kind_deb();
		case 'rpm':
			return m.kind_rpm();
		case 'appimage':
			return m.kind_appimage();
		case 'apk':
			return m.kind_apk();
		default: {
			const unknown: never = build;
			return unknown;
		}
	}
}

/** The name of a build's architecture, as a Mac's owner knows it on macOS. */
function architectureName(build: ReleaseBuild): string {
	switch (build.architecture) {
		case 'universal':
			return m.architecture_universal();
		case 'arm64':
			return build.platform === 'macos' ? m.architecture_apple_silicon() : m.architecture_arm64();
		case 'x64':
			return build.platform === 'macos' ? m.architecture_intel() : m.architecture_x64();
		default: {
			const unknown: never = build.architecture;
			return unknown;
		}
	}
}

/**
 * How a build is named on the page: its kind and its architecture, except for the APK, whose one
 * file serves every device.
 */
export function buildLabel(build: ReleaseBuild): string {
	if (build.platform === 'android') return kindName(build);
	return m.download_build({ kind: kindName(build), architecture: architectureName(build) });
}

/** A file's size, in megabytes, in the page's language (`85.2 MB`, `85,2 Mo`). */
export function formatSize(bytes: number): string {
	return new Intl.NumberFormat(getLocale(), {
		style: 'unit',
		unit: 'megabyte',
		maximumFractionDigits: 1
	}).format(bytes / 1_000_000);
}
