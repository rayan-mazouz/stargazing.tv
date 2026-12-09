/**
 * Reads the latest release's manifest from the download bucket (`{base}/release.json`, where the
 * base is the app path's folder, `app-path.ts`): for the website's build, and for the release
 * recipe and Daily maintenance, which compare versions with it. "No release yet" is decided only by the bucket answering 404 for the manifest; any other
 * failure (another status, a redirect, a network error, a body too large, invalid JSON, an
 * invalid manifest) is an error, so a build never deploys stale or missing downloads, and a
 * release never misjudges what is published.
 *
 * The manifest is cached at Cloudflare's edge for a few minutes (and purged by each release): a
 * query string of its own makes every read miss the cache, so it always gets the bucket's copy.
 * @module
 */

import {
	parseReleaseManifest,
	RELEASE_MANIFEST_FILE_NAME,
	type ReleaseManifest
} from './release-manifest.ts';

/** A manifest lists a few dozen builds: anything longer isn't one. */
const MAX_MANIFEST_CHARACTERS = 256 * 1024;

/** How long the request may take. */
const REQUEST_TIMEOUT_MS = 30_000;

/** The `fetch` the reader uses: the global one, or a fake in tests. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** The result of {@link latestPublishedRelease}. */
export type PublishedReleaseResult =
	| { readonly ok: true; readonly value: ReleaseManifest | undefined }
	| { readonly ok: false; readonly error: string };

/**
 * The manifest of the release in the folder at `base`, `undefined` when there is none yet, or
 * the error that stops the build or the release.
 */
export async function latestPublishedRelease(
	base: string,
	fetchFunction: Fetch = fetch
): Promise<PublishedReleaseResult> {
	const url = `${base}/${RELEASE_MANIFEST_FILE_NAME}`;
	let text: string;
	try {
		// The bucket serves its files directly: a redirect would lead somewhere it doesn't own.
		const response = await fetchFunction(`${url}?fresh=${crypto.randomUUID()}`, {
			redirect: 'error',
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
		});
		if (response.status === 404) return { ok: true, value: undefined };
		if (!response.ok) return { ok: false, error: `${url}: HTTP ${String(response.status)}` };
		text = await response.text();
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		return { ok: false, error: `${url}: ${reason}` };
	}
	if (text.length > MAX_MANIFEST_CHARACTERS) return { ok: false, error: `${url}: too large` };
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return { ok: false, error: `${url}: not JSON` };
	}
	const manifest = parseReleaseManifest(parsed);
	return manifest.ok ? manifest : { ok: false, error: `${url}: ${manifest.error}` };
}
