/**
 * Finds the latest release from an invite code, in the visitor's browser: the code, normalized,
 * leads to its pointer (`/invite/{SHA-256}.json`, see `@stargazing/releases/invite-pointer`),
 * which names the app path, where the release manifest is; both are read from the download bucket
 * and validated in full. The code itself never leaves the browser: only its SHA-256 is in an
 * address.
 *
 * - A code that can't be one (not 8 to 64 letters and digits, once spaces and dashes are dropped)
 *   is refused before anything is read.
 * - No pointer (the bucket answers 404) is a wrong code, and says nothing more.
 * - A pointer without a manifest (404) is a code that works before the first release.
 * - Anything else that goes wrong is a failure the visitor can retry: the network, a timeout, the
 *   bucket answering with another status or a redirect (`upstream`), or a file that isn't valid
 *   (`invalidResponse`).
 *
 * Each read carries a query string of its own (`?fresh=` and a random UUID). The download domain
 * caches `.json` files at the edge (`scripts/download-cache-rule.ts`), and its cache key includes
 * the query string, so these reads always reach the bucket: never a manifest cached before the
 * latest release, and always the CORS headers of this request (an edge copy cached from an app's
 * update check, which sends no `Origin`, has none). Nothing is sent but the address: no
 * credentials, and the referrer policy sends only the website's origin.
 * @module
 */

import type { DownloadOrigin } from '#lib/configuration/website-configuration.ts';
import type { AppPath } from '@stargazing/releases/app-path';
import {
	invitePointerKey,
	normalizeInviteCode,
	parseInvitePointer
} from '@stargazing/releases/invite-pointer';
import { invitePointerUrl, releaseManifestUrl } from './download-url.ts';
import { parseReleaseManifest, type ReleaseManifest } from '@stargazing/releases/release-manifest';

/** How long each read may take. */
const REQUEST_TIMEOUT_MS = 15_000;

/** A pointer is a few dozen bytes: anything longer isn't one. */
const MAX_POINTER_CHARACTERS = 1024;

/** A manifest lists a few dozen builds: anything longer isn't one. */
const MAX_MANIFEST_CHARACTERS = 256 * 1024;

/** The `fetch` the lookup uses: the global one, or a fake in tests. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Why a lookup failed. */
export type ReleaseLookupError =
	/** Not an invite code: not 8 to 64 letters and digits. */
	| 'invalidCode'
	/** No pointer for this code. */
	| 'wrongCode'
	/** The bucket couldn't be reached. */
	| 'network'
	/** A read took longer than its timeout. */
	| 'timeout'
	/** The bucket answered with another status than 200 or 404. */
	| 'upstream'
	/** A file was too large, not JSON, or not valid. */
	| 'invalidResponse'
	/** The caller's signal aborted the lookup. */
	| 'aborted';

/**
 * What a code unlocks: the code, normalized; its app path; and the latest release, or `undefined`
 * before the first.
 */
export interface UnlockedRelease {
	readonly code: string;
	readonly appPath: AppPath;
	readonly release: ReleaseManifest | undefined;
}

/** The result of {@link findRelease}. */
export type ReleaseLookupResult =
	| { readonly ok: true; readonly value: UnlockedRelease }
	| { readonly ok: false; readonly error: ReleaseLookupError };

/** The result of reading one JSON file: its parsed content, none (a 404), or a failure. */
type JsonFile =
	| { readonly status: 'found'; readonly value: unknown }
	| { readonly status: 'notFound' }
	| { readonly status: 'failed'; readonly error: ReleaseLookupError };

/** Whether an abort's `reason` is the timeout's. */
function isTimeout(reason: unknown): boolean {
	return reason instanceof DOMException && reason.name === 'TimeoutError';
}

/** `url` with a query string no other read has used, so the edge cache never answers it. */
function freshUrl(url: string): string {
	return `${url}?${new URLSearchParams({ fresh: crypto.randomUUID() }).toString()}`;
}

/** Reads and parses the JSON file at `url`, at most `maxCharacters` long. */
async function readJson(
	url: string,
	maxCharacters: number,
	signal: AbortSignal,
	fetchFunction: Fetch
): Promise<JsonFile> {
	if (signal.aborted) return { status: 'failed', error: 'aborted' };
	// `AbortSignal.any` is newer than the browsers the website supports: one controller, aborted
	// by the caller's signal or the timeout (whose reason tells them apart), whichever comes first.
	const controller = new AbortController();
	const timer = setTimeout(() => {
		controller.abort(new DOMException('The read timed out', 'TimeoutError'));
	}, REQUEST_TIMEOUT_MS);
	const abort = (): void => {
		controller.abort();
	};
	signal.addEventListener('abort', abort, { once: true });
	try {
		const response = await fetchFunction(freshUrl(url), {
			// The bucket serves its files directly: a redirect would lead somewhere it doesn't own.
			redirect: 'error',
			credentials: 'omit',
			cache: 'no-store',
			signal: controller.signal
		});
		if (response.status === 404) return { status: 'notFound' };
		if (response.status !== 200) return { status: 'failed', error: 'upstream' };
		const text = await response.text();
		if (text.length > maxCharacters) return { status: 'failed', error: 'invalidResponse' };
		try {
			const value: unknown = JSON.parse(text);
			return { status: 'found', value };
		} catch {
			return { status: 'failed', error: 'invalidResponse' };
		}
	} catch {
		// A refused redirect, like a network failure, rejects without aborting.
		if (!controller.signal.aborted) return { status: 'failed', error: 'network' };
		return { status: 'failed', error: isTimeout(controller.signal.reason) ? 'timeout' : 'aborted' };
	} finally {
		clearTimeout(timer);
		signal.removeEventListener('abort', abort);
	}
}

/** The latest release `typed`, an invite code as written, unlocks in the bucket at `origin`, or why there is none. */
export async function findRelease(
	origin: DownloadOrigin,
	typed: string,
	signal: AbortSignal,
	fetchFunction: Fetch = (url, init) => fetch(url, init)
): Promise<ReleaseLookupResult> {
	const code = normalizeInviteCode(typed);
	if (code === undefined) return { ok: false, error: 'invalidCode' };
	const pointerFile = await readJson(
		invitePointerUrl(origin, await invitePointerKey(code)),
		MAX_POINTER_CHARACTERS,
		signal,
		fetchFunction
	);
	if (pointerFile.status === 'failed') return { ok: false, error: pointerFile.error };
	if (pointerFile.status === 'notFound') return { ok: false, error: 'wrongCode' };
	const appPath = parseInvitePointer(pointerFile.value);
	if (appPath === undefined) return { ok: false, error: 'invalidResponse' };

	const manifestFile = await readJson(
		releaseManifestUrl(origin, appPath),
		MAX_MANIFEST_CHARACTERS,
		signal,
		fetchFunction
	);
	if (manifestFile.status === 'failed') return { ok: false, error: manifestFile.error };
	if (manifestFile.status === 'notFound') {
		return { ok: true, value: { code, appPath, release: undefined } };
	}
	const manifest = parseReleaseManifest(manifestFile.value);
	if (!manifest.ok) return { ok: false, error: 'invalidResponse' };
	return { ok: true, value: { code, appPath, release: manifest.value } };
}
