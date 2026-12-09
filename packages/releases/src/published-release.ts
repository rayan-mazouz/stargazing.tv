/**
 * Reads what the download bucket publishes (in the app path's folder, `{base}`, `app-path.ts`),
 * for the release recipe and Daily maintenance: the latest release's manifest
 * (`{base}/release.json`), the versions the feeds name, and the highest version any of its
 * documents names (the manifest and every feed). A release that failed after uploading its feeds but before its manifest has
 * already reached the apps through those feeds, so the next release must be greater than that
 * version too, or two different builds would carry one version.
 *
 * "No release yet" is decided only by the bucket answering 404; any other failure (another
 * status, a redirect, a network error, a body too large, invalid JSON, an invalid document) is an
 * error, so a release never misjudges what is published. Errors name the file, never its
 * address, which holds the app path, a secret.
 *
 * The documents are cached at Cloudflare's edge (and purged by each release): a query string of
 * its own makes every read miss the cache, so it always gets the bucket's copy.
 * @module
 */

import * as v from 'valibot';
import { ANDROID_FEED_FILE_NAME, parseAndroidFeed } from './android-feed.ts';
import { DESKTOP_FEED_FILE_NAMES } from './desktop-feeds.ts';
import {
	parseReleaseManifest,
	RELEASE_MANIFEST_FILE_NAME,
	type ReleaseManifest
} from './release-manifest.ts';
import { compareVersions, versionSchema, type Version } from './version.ts';

/** A manifest lists a few dozen builds, and a feed a few files: anything longer isn't one. */
const MAX_DOCUMENT_CHARACTERS = 256 * 1024;

/** How long each request may take. */
const REQUEST_TIMEOUT_MS = 30_000;

/** The `fetch` the reader uses: the global one, or a fake in tests. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** A result of this module: a value, or the error that stops the release. */
export type PublishedResult<T> =
	{ readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

/** The result of {@link latestPublishedRelease}. */
export type PublishedReleaseResult = PublishedResult<ReleaseManifest | undefined>;

/**
 * The JSON document `name` in the folder at `base`, `undefined` when the bucket has none (404),
 * or why it couldn't be read.
 */
async function readDocument(
	base: string,
	name: string,
	fetchFunction: Fetch
): Promise<PublishedResult<unknown>> {
	let text: string;
	try {
		// The bucket serves its files directly: a redirect would lead somewhere it doesn't own.
		const response = await fetchFunction(`${base}/${name}?fresh=${crypto.randomUUID()}`, {
			redirect: 'error',
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
		});
		if (response.status === 404) return { ok: true, value: undefined };
		if (!response.ok) return { ok: false, error: `${name}: HTTP ${String(response.status)}` };
		text = await response.text();
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		return { ok: false, error: `${name}: ${reason.replaceAll(base, '{download folder}')}` };
	}
	if (text.length > MAX_DOCUMENT_CHARACTERS) return { ok: false, error: `${name}: too large` };
	try {
		return { ok: true, value: JSON.parse(text) };
	} catch {
		return { ok: false, error: `${name}: not JSON` };
	}
}

/**
 * The manifest of the release in the folder at `base`, `undefined` when there is none yet, or
 * the error that stops the release.
 */
export async function latestPublishedRelease(
	base: string,
	fetchFunction: Fetch = fetch
): Promise<PublishedReleaseResult> {
	const document = await readDocument(base, RELEASE_MANIFEST_FILE_NAME, fetchFunction);
	if (!document.ok) return document;
	if (document.value === undefined) return { ok: true, value: undefined };
	const manifest = parseReleaseManifest(document.value);
	return manifest.ok
		? manifest
		: { ok: false, error: `${RELEASE_MANIFEST_FILE_NAME}: ${manifest.error}` };
}

/** A desktop feed, as far as the version it names: electron-updater reads its `version`. */
const desktopFeedVersionSchema = v.object({ version: versionSchema });

/**
 * The version the feed `name` names, `undefined` when there is no such feed: a desktop feed's
 * `version`, or the Android feed's `versionName` (its `version` is the feed format's), validated
 * in full against the folder at `base`.
 */
async function feedVersion(
	base: string,
	name: string,
	fetchFunction: Fetch
): Promise<PublishedResult<Version | undefined>> {
	const document = await readDocument(base, name, fetchFunction);
	if (!document.ok) return document;
	if (document.value === undefined) return { ok: true, value: undefined };
	if (name === ANDROID_FEED_FILE_NAME) {
		const feed = parseAndroidFeed(document.value, base);
		return feed.ok
			? { ok: true, value: feed.value.versionName }
			: { ok: false, error: `${name}: ${feed.error}` };
	}
	const parsed = v.safeParse(desktopFeedVersionSchema, document.value);
	return parsed.success
		? { ok: true, value: parsed.output.version }
		: { ok: false, error: `${name}: names no version` };
}

/** What the bucket publishes: the latest release's manifest, and the versions its documents name. */
export interface Published {
	readonly manifest: ReleaseManifest | undefined;
	/** Every version the feeds name, each once, in increasing order. */
	readonly feeds: readonly Version[];
	/** The highest version the manifest or any feed names; `undefined` when none exists. */
	readonly highest: Version | undefined;
}

/**
 * The manifest in the folder at `base` and the highest version it or any feed names, or the
 * error that stops the release (a document that can't be read or names no version included).
 */
export async function publishedVersions(
	base: string,
	fetchFunction: Fetch = fetch
): Promise<PublishedResult<Published>> {
	const [manifest, ...feeds] = await Promise.all([
		latestPublishedRelease(base, fetchFunction),
		...[...DESKTOP_FEED_FILE_NAMES, ANDROID_FEED_FILE_NAME].map((name) =>
			feedVersion(base, name, fetchFunction)
		)
	]);
	if (!manifest.ok) return manifest;
	const feedVersions = new Set<Version>();
	for (const feed of feeds) {
		if (!feed.ok) return feed;
		if (feed.value !== undefined) feedVersions.add(feed.value);
	}
	const named = new Set(feedVersions);
	if (manifest.value !== undefined) named.add(manifest.value.release);
	return {
		ok: true,
		value: {
			manifest: manifest.value,
			feeds: [...feedVersions].sort(compareVersions),
			highest: [...named].sort(compareVersions).at(-1)
		}
	};
}
