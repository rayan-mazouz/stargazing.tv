/**
 * The address of a build to download: a release asset of the releases repository on GitHub,
 * under the release's tag. Built from the configured repository and the manifest's validated
 * version and file name, never taken from the manifest as a URL, so a manifest can only ever
 * point at the releases repository's own assets.
 * @module
 */

import type { ReleasesRepository } from '#lib/configuration/website-configuration.ts';

/** GitHub, which serves the releases repository's assets. */
const GITHUB_ORIGIN = 'https://github.com';

/** The tag of a release: its version after a `v`, as the release recipe tags it. */
export function releaseTag(release: string): string {
	return `v${release}`;
}

/**
 * The download link of `file`, an asset of `release` in `repository`.
 *
 * @example
 * downloadUrl('owner/releases', '1.4.0', 'stargazing-1.4.0.apk');
 * // 'https://github.com/owner/releases/releases/download/v1.4.0/stargazing-1.4.0.apk'
 */
export function downloadUrl(repository: ReleasesRepository, release: string, file: string): string {
	const path = `/${repository}/releases/download/${encodeURIComponent(releaseTag(release))}/${encodeURIComponent(file)}`;
	return new URL(path, GITHUB_ORIGIN).href;
}
