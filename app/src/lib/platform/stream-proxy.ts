/**
 * The stream proxy, as the page reaches it. Stream hosts serve their playlists, segments, caption
 * files and thumbnails only to requests carrying the playback headers of their set, which a page
 * can't set, so the shells fetch them natively behind a same-origin path:
 * `app://stargazing/stream?url=…&headers=…` in the desktop app, `https://localhost/stream?…` in
 * the Android app, and, in `just dev`, the Vite dev server's origin, where the desktop shell routes
 * the same path to the same proxy. The proxy adds the headers itself; the page only names the
 * file, its header set and, for part of it, a `Range`.
 * @module
 */

import { strictStreamUrl, type StrictStreamUrlError } from '@stargazing/stream-proxy/stream-url';
import { failure, success, type Result } from '#lib/result.ts';

/** The proxy's path, under the page's own origin in every shell. */
export const STREAM_PROXY_PATH = '/stream';

/** The status the proxy answers a URL it refuses with. */
const REFUSED_URL_STATUS = 400;

/**
 * The playback headers a stream's hosts need, by the name of their set (telescope's
 * `PlaybackHeaderSet`, which the streams module checks this follows): `cinejoy` for the stream
 * API's providers, `megaplay` for Vega's, `castle` for Rigel's (none: its hosts' domains change,
 * so it goes through the proxy all the same), `kisskh` for Capella's (its API too, which a page
 * can't read).
 */
export type PlaybackHeaderSet = 'cinejoy' | 'megaplay' | 'castle' | 'kisskh';

/**
 * The same-origin URL that fetches `url` (a stream host's file) through the proxy with the
 * playback headers of `headerSet`, with `url` written in the strict form the proxies accept
 * (`strictStreamUrl`, see `docs/architecture/stream-proxy.md`). Fails when no writing makes the
 * proxy accept it (not `https:`, an IP address, too long, …): the proxy would refuse it.
 *
 * @example
 * streamProxyUrl('https://cdn.example.com/a|b.m3u8', 'cinejoy'); // { ok: true, value: '/stream?url=https%3A%2F%2Fcdn.example.com%2Fa%257Cb.m3u8&headers=cinejoy' }
 */
export function streamProxyUrl(
	url: string,
	headerSet: PlaybackHeaderSet
): Result<string, StrictStreamUrlError> {
	const strict = strictStreamUrl(url);
	if (!strict.ok) return failure(strict.error);
	return success(
		`${STREAM_PROXY_PATH}?url=${encodeURIComponent(strict.value)}&headers=${headerSet}`
	);
}

/**
 * A request to a stream host, as telescope makes it: the file, the headers it needs (by their
 * set, which the proxy sends), and its signal.
 */
export type StreamHostFetch = (
	url: string,
	init: {
		readonly headers: Readonly<Record<string, string>>;
		readonly headerSet: PlaybackHeaderSet;
		readonly signal: AbortSignal;
	}
) => Promise<Response>;

/**
 * Fetches a stream host's file through the proxy, naming its header set. Of the headers asked
 * for, only `Range` is sent: the proxy sends the playback headers itself and refuses any other. A
 * URL the proxy would refuse gets its answer, a 400, without asking it.
 */
export const fetchThroughStreamProxy: StreamHostFetch = (url, { headers, headerSet, signal }) => {
	const proxied = streamProxyUrl(url, headerSet);
	if (!proxied.ok) return Promise.resolve(new Response(null, { status: REFUSED_URL_STATUS }));
	const range = headers['Range'];
	return fetch(proxied.value, {
		headers: range === undefined ? {} : { Range: range },
		signal,
		credentials: 'omit'
	});
};
