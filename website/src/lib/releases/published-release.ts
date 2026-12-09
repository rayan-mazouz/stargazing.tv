/**
 * Reads the latest release's manifest from the download bucket
 * (`{PUBLIC_DOWNLOAD_ORIGIN}/release.json`), when the website is built for a deploy. "No release
 * yet" is decided only by the bucket answering 404 for the manifest; any other failure (another
 * status, a redirect, a network error, a body too large, invalid JSON, an invalid manifest) is an
 * error, so a build never deploys stale or missing downloads by mistake.
 *
 * The download domain caches the manifest at the edge (see `scripts/download-cache-rule.ts`), so
 * each read carries a query string of its own: the cache key includes it, and a key the cache has
 * never seen is read from the bucket itself. A build right after a release thus never lists the
 * release before it.
 * @module
 */

import type { DownloadOrigin } from '#lib/configuration/website-configuration.ts';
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
 * The manifest of the release in the bucket at `origin`, `undefined` when the bucket has none
 * yet, or the error that stops the build.
 */
export async function latestPublishedRelease(
	origin: DownloadOrigin,
	fetchFunction: Fetch = fetch
): Promise<PublishedReleaseResult> {
	const url = new URL(`/${RELEASE_MANIFEST_FILE_NAME}`, origin).href;
	const freshUrl = `${url}?${new URLSearchParams({ build: crypto.randomUUID() }).toString()}`;
	let text: string;
	try {
		// The bucket serves its files directly: a redirect would lead somewhere it doesn't own.
		const response = await fetchFunction(freshUrl, {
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
