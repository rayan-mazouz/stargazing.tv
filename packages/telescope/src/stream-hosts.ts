/**
 * Requests to stream hosts (playlists, segments, thumbnail indexes and
 * chapters), made through the caller's `fetch` so an app can route them
 * through its own proxy.
 *
 * @module
 */
import { describeUrl, getHead, getText, readBody } from './http.ts';
import playbackHeaders from './playback-headers.json' with { type: 'json' };
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import type { Result } from './result.ts';

/**
 * Headers every request to a stream host must carry: some hosts (Light's)
 * only serve requests that appear to come from cinejoy.pk, and refuse other
 * origins. A page can't set them; see `StreamHostFetch`. They live in
 * `playback-headers.json`, which Android's stream proxy tests read too.
 */
export const PLAYBACK_HEADERS: Readonly<{ Origin: string; Referer: string }> = Object.freeze({
	Origin: playbackHeaders.Origin,
	Referer: playbackHeaders.Referer
});

/**
 * The `fetch` the library uses for every request to a stream host. `init`
 * carries `PLAYBACK_HEADERS` and nothing else: the library never sends
 * `Range`, and reads only the part of a body it needs. The global `fetch`
 * fits; in a browser or WebView, which drop the `Origin` and `Referer`
 * headers, pass one that sends the request through a proxy that sets them.
 *
 * @example
 * // Route through the app's own same-origin proxy, which adds PLAYBACK_HEADERS itself.
 * const proxyFetch: StreamHostFetch = (url, { signal }) =>
 *   fetch(`/stream?url=${encodeURIComponent(url)}`, { signal });
 */
export type StreamHostFetch = (
	url: string,
	init: { readonly headers: Readonly<Record<string, string>>; readonly signal: AbortSignal }
) => Promise<Response>;

/** Largest playlist accepted (the longest seen, a three-hour movie in 4-second segments, is about 100 KiB). */
export const MAX_PLAYLIST_BYTES = 4 * 1024 * 1024;

/**
 * Fetches a file from a stream host with `PLAYBACK_HEADERS`.
 *
 * Fails with "blocked" on 401, 403 or 404: the provider has just handed out
 * this URL, so those mean the host refused the request, not that the file is
 * missing. Fails with "failed" on any other error status. Rejects like `fetch`
 * when the request itself fails.
 */
export async function fetchFromStreamHost(
	fetch: StreamHostFetch,
	url: string,
	signal: AbortSignal
): Promise<ProviderResult<Response>> {
	const response = await fetch(url, { headers: { ...PLAYBACK_HEADERS }, signal });
	if (response.ok) return { ok: true, value: response };
	await response.body?.cancel().catch(() => undefined);
	const status = String(response.status);
	if (response.status === 401 || response.status === 403 || response.status === 404) {
		return providerFailure('blocked', `host refused ${describeUrl(url)} (HTTP ${status})`);
	}
	return providerFailure('failed', `${describeUrl(url)}: HTTP ${status}`);
}

/**
 * Fetches a playlist from a stream host and returns its text.
 *
 * Fails with "outdated" when the file isn't an HLS playlist or is too large;
 * see `fetchFromStreamHost` for the rest.
 */
export async function fetchPlaylist(
	fetch: StreamHostFetch,
	url: string,
	signal: AbortSignal
): Promise<ProviderResult<string>> {
	const response = await fetchFromStreamHost(fetch, url, signal);
	if (!response.ok) return response;
	const body = await readBody(response.value, MAX_PLAYLIST_BYTES);
	if (!body.ok) return providerFailure('outdated', `${describeUrl(url)}: ${body.message}`);
	const text = new TextDecoder().decode(body.value);
	if (!text.startsWith('#EXTM3U')) {
		return providerFailure('outdated', `${describeUrl(url)} is not an HLS playlist`);
	}
	return { ok: true, value: text };
}

/**
 * Options of the functions that read a file from a stream host (`getThumbnails`,
 * `getChapters`, `probeVariant`, `probeAudioRendition`).
 */
export interface StreamHostOptions {
	/** Used for the request, as in `findStreams`. Defaults to the global `fetch`. */
	readonly fetch?: StreamHostFetch;
	/** Aborts the request. */
	readonly signal?: AbortSignal;
}

/**
 * GETs a text file from a stream host with `PLAYBACK_HEADERS`, a timeout
 * and a size limit (see `getText`). A host that doesn't receive the headers
 * answers 403 or 404 (`upstream` or `notFound`).
 */
export function getStreamHostText(
	url: string,
	maxBytes: number,
	options: StreamHostOptions
): Promise<Result<string>> {
	return getText(url, {
		...(options.fetch === undefined ? {} : { fetch: options.fetch }),
		headers: { ...PLAYBACK_HEADERS },
		signal: options.signal,
		maxBytes
	});
}

/**
 * GETs the first `length` bytes of a file from a stream host with `PLAYBACK_HEADERS` and a
 * timeout (see `getHead`).
 */
export function getStreamHostHead(
	url: string,
	length: number,
	options: StreamHostOptions
): Promise<Result<Uint8Array>> {
	return getHead(url, {
		...(options.fetch === undefined ? {} : { fetch: options.fetch }),
		headers: { ...PLAYBACK_HEADERS },
		signal: options.signal,
		maxBytes: length
	});
}
