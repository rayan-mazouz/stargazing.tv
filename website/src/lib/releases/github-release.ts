/**
 * Reads the latest release's manifest from the releases repository on GitHub, when the website
 * is built for a deploy. "No release yet" is decided only by the repository's release list being
 * empty (a successful answer with no release); any other failure (the repository missing, a
 * release without its manifest, an invalid manifest, a network error) is an error, so a build
 * never deploys stale or missing downloads by mistake.
 *
 * Every answer is validated: the API's responses by schema, the manifest's address against the
 * repository's release assets, the manifest itself in full, and its version against the
 * release's tag.
 * @module
 */

import * as v from 'valibot';
import type { ReleasesRepository } from '#lib/configuration/website-configuration.ts';
import { releaseTag } from './download-url.ts';
import {
	parseReleaseManifest,
	RELEASE_MANIFEST_FILE_NAME,
	type ReleaseManifest
} from './release-manifest.ts';

/** GitHub's REST API. */
const GITHUB_API_ORIGIN = 'https://api.github.com';

/** A manifest lists a few dozen builds: anything longer isn't one. */
const MAX_MANIFEST_CHARACTERS = 256 * 1024;

/** How long each request may take. */
const REQUEST_TIMEOUT_MS = 30_000;

/** The `fetch` the reader uses: the global one, or a fake in tests. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** The result of {@link latestReleaseFromGitHub}. */
export type LatestReleaseResult =
	| { readonly ok: true; readonly value: ReleaseManifest | undefined }
	| { readonly ok: false; readonly error: string };

const releaseListSchema = v.array(v.unknown());

const latestReleaseSchema = v.object({
	tag_name: v.string(),
	assets: v.array(v.object({ name: v.string(), browser_download_url: v.string() }))
});

/** The request headers of GitHub's API, with the token when there is one. */
function apiHeaders(token: string | undefined): Record<string, string> {
	return {
		Accept: 'application/vnd.github+json',
		'X-GitHub-Api-Version': '2022-11-28',
		// GitHub refuses requests without a user agent; this one names no one.
		'User-Agent': 'stargazing-website-build',
		...(token === undefined ? {} : { Authorization: `Bearer ${token}` })
	};
}

/** Fetches `url` and reads its body as JSON, or says why it couldn't. */
async function fetchJson(
	fetchFunction: Fetch,
	url: string,
	headers: Record<string, string>
): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> {
	try {
		const response = await fetchFunction(url, {
			headers,
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
		});
		if (!response.ok) return { ok: false, error: `${url}: HTTP ${String(response.status)}` };
		const text = await response.text();
		if (text.length > MAX_MANIFEST_CHARACTERS) return { ok: false, error: `${url}: too large` };
		return { ok: true, value: JSON.parse(text) };
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		return { ok: false, error: `${url}: ${reason}` };
	}
}

/**
 * The manifest of the latest release of `repository`, `undefined` when the repository has no
 * release yet, or the error that stops the build.
 *
 * @param token A GitHub token, for a higher rate limit (CI's own); never sent anywhere else, and
 * never part of an error message.
 */
export async function latestReleaseFromGitHub(
	repository: ReleasesRepository,
	token: string | undefined,
	fetchFunction: Fetch = fetch
): Promise<LatestReleaseResult> {
	const headers = apiHeaders(token);
	const repositoryUrl = `${GITHUB_API_ORIGIN}/repos/${repository}`;

	const list = await fetchJson(fetchFunction, `${repositoryUrl}/releases?per_page=1`, headers);
	if (!list.ok) return list;
	const releases = v.safeParse(releaseListSchema, list.value);
	if (!releases.success) return { ok: false, error: 'the release list is not a list' };
	if (releases.output.length === 0) return { ok: true, value: undefined };

	const latest = await fetchJson(fetchFunction, `${repositoryUrl}/releases/latest`, headers);
	if (!latest.ok) return latest;
	const release = v.safeParse(latestReleaseSchema, latest.value);
	if (!release.success) return { ok: false, error: 'the latest release is not a release' };

	const asset = release.output.assets.find((item) => item.name === RELEASE_MANIFEST_FILE_NAME);
	if (asset === undefined) {
		return {
			ok: false,
			error: `the latest release, ${release.output.tag_name}, has no ${RELEASE_MANIFEST_FILE_NAME}`
		};
	}
	const assetsPrefix = `https://github.com/${repository}/releases/download/`;
	if (!asset.browser_download_url.startsWith(assetsPrefix)) {
		return { ok: false, error: `${RELEASE_MANIFEST_FILE_NAME} is not a release asset` };
	}

	// The asset's address is on github.com, which redirects to its file: no API headers there.
	const file = await fetchJson(fetchFunction, asset.browser_download_url, {
		'User-Agent': 'stargazing-website-build'
	});
	if (!file.ok) return file;
	const manifest = parseReleaseManifest(file.value);
	if (!manifest.ok) return manifest;
	if (releaseTag(manifest.value.release) !== release.output.tag_name) {
		return {
			ok: false,
			error: `${RELEASE_MANIFEST_FILE_NAME} describes ${manifest.value.release}, but the release is ${release.output.tag_name}`
		};
	}
	return { ok: true, value: manifest.value };
}
