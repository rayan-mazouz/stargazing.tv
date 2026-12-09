/**
 * The address of a build to download: a file of the download bucket, under its release's
 * version (`{PUBLIC_DOWNLOAD_ORIGIN}/{release}/{file}`). Built from the configured origin and the
 * manifest's validated version and file name, never taken from the manifest as a URL, so a
 * manifest can only ever point at the bucket's own files.
 * @module
 */

import type { DownloadOrigin } from '#lib/configuration/website-configuration.ts';

/**
 * The download link of `file`, a build of `release` in the bucket at `origin`.
 *
 * @example
 * downloadUrl('https://download.stargazing.tv', '1.4.0', 'stargazing-1.4.0.apk');
 * // 'https://download.stargazing.tv/1.4.0/stargazing-1.4.0.apk'
 */
export function downloadUrl(origin: DownloadOrigin, release: string, file: string): string {
	return new URL(`/${encodeURIComponent(release)}/${encodeURIComponent(file)}`, origin).href;
}
