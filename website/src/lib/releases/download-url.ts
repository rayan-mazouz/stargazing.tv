/**
 * The addresses the website reads and links to in the download bucket, built from the configured
 * origin and validated values only, never from a URL found in a file:
 *
 * - an invite code's pointer: `{PUBLIC_DOWNLOAD_ORIGIN}/invite/{SHA-256}.json`, its key from
 *   `@stargazing/releases/invite-pointer`;
 * - the release manifest: `{PUBLIC_DOWNLOAD_ORIGIN}/{app path}/release.json`;
 * - a build: `{PUBLIC_DOWNLOAD_ORIGIN}/{app path}/{release}/{file}`.
 *
 * Each segment is percent-encoded, so a `/` can't add one; a `.` or `..` segment, which URL
 * parsing would resolve (even encoded), is refused. The validated values (the pointer's key, the
 * app path, the version, the file name) can never be one, so a refusal is a bug.
 * @module
 */

import type { DownloadOrigin } from '#lib/configuration/website-configuration.ts';
import type { AppPath } from '@stargazing/releases/app-path';
import { RELEASE_MANIFEST_FILE_NAME } from '@stargazing/releases/release-manifest';

/**
 * The address of the file at `segments` in the bucket at `origin`.
 *
 * @throws {Error} On an empty, `.` or `..` segment: the callers' validated values never are.
 */
function bucketUrl(origin: DownloadOrigin, segments: readonly string[]): string {
	for (const segment of segments) {
		if (segment === '' || segment === '.' || segment === '..') {
			throw new Error(`Not a path segment: ${JSON.stringify(segment)}`);
		}
	}
	return new URL(`/${segments.map(encodeURIComponent).join('/')}`, origin).href;
}

/** The pointer file at `key`, as `invitePointerKey` gives it (`invite/{SHA-256}.json`). */
export function invitePointerUrl(origin: DownloadOrigin, key: string): string {
	return bucketUrl(origin, key.split('/'));
}

/** The latest release's manifest, in the app path's folder. */
export function releaseManifestUrl(origin: DownloadOrigin, appPath: AppPath): string {
	return bucketUrl(origin, [appPath, RELEASE_MANIFEST_FILE_NAME]);
}

/**
 * The download link of `file`, a build of `release`, in the app path's folder.
 *
 * @example
 * downloadUrl('https://download.stargazing.tv', appPath, '1.4.0', 'stargazing-1.4.0.apk');
 * // 'https://download.stargazing.tv/{appPath}/1.4.0/stargazing-1.4.0.apk'
 */
export function downloadUrl(
	origin: DownloadOrigin,
	appPath: AppPath,
	release: string,
	file: string
): string {
	return bucketUrl(origin, [appPath, release, file]);
}
