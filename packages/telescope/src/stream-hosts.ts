/**
 * Requests to stream hosts (playlists, segments, thumbnail indexes and
 * chapters), made through the caller's `fetch` so an app can route them
 * through its own proxy.
 *
 * @module
 */
import { describeUrl, getHead, getText, readBody, requestFile, type FileRequest } from './http.ts';
import playbackHeaders from './playback-headers.json' with { type: 'json' };
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import type { Result } from './result.ts';

/**
 * The sets of headers a stream host's files are requested with, one per family of hosts: most
 * serve only requests that appear to come from the site they serve (`cinejoy`: the stream API's
 * hosts, which refuse other origins; `megaplay`: Vega's, which refuse cinejoy's; `kisskh`:
 * Capella's, whose API has no CORS headers, so a page can't read it; `moviez`: Betelgeuse's,
 * Moviez's API and the Uqload hosts it hands out; `miaw`: miaw.tv's API and the hosts it leads
 * to, which refuse other referrers). `castle` (Rigel's hosts) is empty: they serve anyone, but
 * their domains change, so a page reaches them through the same proxy. A stream names its set (`Stream.headerSet`), and every request for its files
 * carries it. A page can't set these headers; see `StreamHostFetch`.
 */
export type PlaybackHeaderSet = keyof typeof playbackHeaders;

/** Every header set, by name. */
export const PLAYBACK_HEADER_SETS: readonly PlaybackHeaderSet[] = Object.freeze([
	'cinejoy',
	'megaplay',
	'castle',
	'kisskh',
	'moviez',
	'miaw'
]);

/**
 * The headers of each set: an `Origin` and a `Referer` (none for `castle`), and for MegaPlay's,
 * the `X-Requested-With` its sources require (its hosts take it on every file). They live in
 * `playback-headers.json`, which the stream proxies send them from (Android's tests read it too).
 */
export const PLAYBACK_HEADERS: Readonly<{
	[Set in PlaybackHeaderSet]: Readonly<(typeof playbackHeaders)[Set]>;
}> = Object.freeze({
	cinejoy: Object.freeze({ ...playbackHeaders.cinejoy }),
	megaplay: Object.freeze({ ...playbackHeaders.megaplay }),
	castle: Object.freeze({ ...playbackHeaders.castle }),
	kisskh: Object.freeze({ ...playbackHeaders.kisskh }),
	moviez: Object.freeze({ ...playbackHeaders.moviez }),
	miaw: Object.freeze({ ...playbackHeaders.miaw })
});

/**
 * The `fetch` the library uses for every request to a stream host. `init` carries the headers of
 * `headerSet` (`PLAYBACK_HEADERS`) and nothing else: the library never sends `Range`, and reads
 * only the part of a body it needs. The global `fetch` fits, sending `headers`; in a browser or
 * WebView, which drop the `Origin` and `Referer` headers, pass one that sends the request through
 * a proxy that sets those of `headerSet`.
 *
 * @example
 * // Route through the app's own same-origin proxy, which adds the set's headers itself.
 * const proxyFetch: StreamHostFetch = (url, { headerSet, signal }) =>
 *   fetch(`/stream?url=${encodeURIComponent(url)}&headers=${headerSet}`, { signal });
 */
export type StreamHostFetch = (
	url: string,
	init: {
		readonly headers: Readonly<Record<string, string>>;
		readonly headerSet: PlaybackHeaderSet;
		readonly signal: AbortSignal;
		/**
		 * A JSON body: the request is then a `POST` of it, with `Content-Type: application/json`.
		 * Only Betelgeuse's stream request (`MOVIEZ_STREAM_URL`, `moviez` headers) sends one: the
		 * app's proxies forward that single `POST` and no other.
		 */
		readonly body?: string;
	}
) => Promise<Response>;

/** The global `fetch`, sending the set's headers itself: what Node and servers use. */
export const globalStreamHostFetch: StreamHostFetch = (url, { headers, signal, body }) =>
	body === undefined
		? fetch(url, { headers, signal })
		: fetch(url, {
				method: 'POST',
				headers: { ...headers, 'Content-Type': 'application/json' },
				body,
				signal
			});

/** Largest playlist accepted (the longest seen, a three-hour movie in 4-second segments, is about 100 KiB). */
export const MAX_PLAYLIST_BYTES = 4 * 1024 * 1024;

/**
 * Fetches a file from a stream host with the headers of `headerSet`.
 *
 * Fails with "blocked" on 401, 403 or 404: the provider has just handed out
 * this URL, so those mean the host refused the request, not that the file is
 * missing. Fails with "failed" on any other error status. Rejects like `fetch`
 * when the request itself fails.
 */
export async function fetchFromStreamHost(
	fetch: StreamHostFetch,
	url: string,
	headerSet: PlaybackHeaderSet,
	signal: AbortSignal
): Promise<ProviderResult<Response>> {
	const headers = { ...PLAYBACK_HEADERS[headerSet] };
	const response = await fetch(url, { headers, headerSet, signal });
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
	headerSet: PlaybackHeaderSet,
	signal: AbortSignal
): Promise<ProviderResult<string>> {
	const response = await fetchFromStreamHost(fetch, url, headerSet, signal);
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
 * Options of the functions that read a file from a stream host (`getThumbnails`, `getChapters`,
 * `getSegmentList`, `probeAudioRendition`).
 */
export interface StreamHostOptions {
	/** The headers the file's host needs: its stream's `headerSet`. */
	readonly headerSet: PlaybackHeaderSet;
	/** Used for the request, as in `findStreams`. Defaults to the global `fetch`. */
	readonly fetch?: StreamHostFetch;
	/** Aborts the request. */
	readonly signal?: AbortSignal;
}

/** The request of `getText` and `getHead` for a stream host's file, with its set's headers. */
function streamHostRequest(options: StreamHostOptions, maxBytes: number): FileRequest {
	const { headerSet, signal } = options;
	const fetch = options.fetch ?? globalStreamHostFetch;
	return {
		fetch: (url, init) => fetch(url, { ...init, headerSet }),
		headers: { ...PLAYBACK_HEADERS[headerSet] },
		signal,
		maxBytes
	};
}

/**
 * GETs a text file from a stream host with its set's headers, a timeout and a size limit (see
 * `getText`). A host that doesn't receive the headers answers 403 or 404 (`upstream` or
 * `notFound`).
 */
export function getStreamHostText(
	url: string,
	maxBytes: number,
	options: StreamHostOptions
): Promise<Result<string>> {
	return getText(url, streamHostRequest(options, maxBytes));
}

/**
 * GETs a file from a stream host with its set's headers and a timeout of `timeoutMs`, and reads a
 * successful answer with `read` (see `requestFile`).
 */
export function readStreamHostFile<Value>(
	url: string,
	options: StreamHostOptions,
	timeoutMs: number,
	read: (response: Response) => Promise<Result<Value>>
): Promise<Result<Value>> {
	// `maxBytes` is `read`'s to enforce.
	const request = streamHostRequest(options, Number.POSITIVE_INFINITY);
	return requestFile(url, { ...request, timeoutMs }, read);
}

/**
 * GETs the first `length` bytes of a file from a stream host with its set's headers and a timeout
 * (see `getHead`).
 */
export function getStreamHostHead(
	url: string,
	length: number,
	options: StreamHostOptions
): Promise<Result<Uint8Array>> {
	return getHead(url, streamHostRequest(options, length));
}
