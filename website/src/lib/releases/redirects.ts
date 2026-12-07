/**
 * The website's `_redirects`, Cloudflare Pages' redirect rules, generated when the website is
 * built (by `latest-release-plugin.ts`) from the latest release:
 *
 * - the short links meant to be typed, on a TV's downloader app above all: `/apk` and `/android`
 *   download the latest APK, `/windows` the Windows installer; `/mac` and `/linux` open the
 *   download page at that platform, since they need a choice of architecture or package. Before
 *   the first release, each opens the download page.
 * - the invite pages: every `/together/{code}` address, in each language, is served the shell
 *   `invite.html` (the build's fallback page) with the status 200; its script reads the code.
 *
 * A short link redirects with 302, since it moves with every release.
 * @module
 */

import type { ReleasesRepository } from '#lib/configuration/website-configuration.ts';
import { downloadUrl } from './download-url.ts';
import type { Platform, ReleaseManifest } from './release-manifest.ts';

/** The download page, which every short link opens before the first release. */
const DOWNLOAD_PAGE = '/download';

/** A short link and where it leads. */
interface ShortLink {
	readonly path: string;
	readonly target: string;
}

/** The URL of the only build of `platform`, or the download page when the release has none. */
function onlyBuild(
	release: ReleaseManifest,
	repository: ReleasesRepository,
	platform: Platform
): string {
	const build = release.builds.find((candidate) => candidate.platform === platform);
	return build === undefined ? DOWNLOAD_PAGE : downloadUrl(repository, release.release, build.file);
}

/** Every short link, for `release` (or `undefined` before the first release). */
export function shortLinks(
	release: ReleaseManifest | undefined,
	repository: ReleasesRepository
): readonly ShortLink[] {
	const paths = ['/apk', '/android', '/windows', '/mac', '/linux'];
	if (release === undefined) return paths.map((path) => ({ path, target: DOWNLOAD_PAGE }));
	const apk = onlyBuild(release, repository, 'android');
	return [
		{ path: '/apk', target: apk },
		{ path: '/android', target: apk },
		{ path: '/windows', target: onlyBuild(release, repository, 'windows') },
		{ path: '/mac', target: `${DOWNLOAD_PAGE}#macos` },
		{ path: '/linux', target: `${DOWNLOAD_PAGE}#linux` }
	];
}

/** The whole `_redirects` file. */
export function redirectsFile(
	release: ReleaseManifest | undefined,
	repository: ReleasesRepository
): string {
	return [
		'# Generated when the website is built (src/lib/releases/redirects.ts).',
		...shortLinks(release, repository).map(({ path, target }) => `${path} ${target} 302`),
		'/together/* /invite 200',
		'/fr/together/* /invite 200',
		''
	].join('\n');
}
