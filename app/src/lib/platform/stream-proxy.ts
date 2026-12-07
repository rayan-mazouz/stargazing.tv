/**
 * The stream proxy, as the page reaches it. Stream hosts serve their playlists, segments, caption
 * files and thumbnails only to requests carrying the playback headers, which a page can't set, so
 * the shells fetch them natively behind a same-origin path: `app://stargazing/stream?url=…` in
 * the desktop app, `https://localhost/stream?url=…` in the Android app, and, in `just dev`, the
 * Vite dev server's origin, where the desktop shell routes the same path to the same proxy. The
 * proxy adds the headers itself; the page only names the file and, for part of it, a `Range`.
 * @module
 */

/** The proxy's path, under the page's own origin in every shell. */
export const STREAM_PROXY_PATH = '/stream';

/**
 * The same-origin URL that fetches `url` (a stream host's file) through the proxy. The proxy
 * checks the URL itself (`https:`, a domain name) and refuses any other.
 *
 * @example
 * streamProxyUrl('https://cdn.example.com/a b.m3u8'); // '/stream?url=https%3A%2F%2Fcdn.example.com%2Fa%20b.m3u8'
 */
export function streamProxyUrl(url: string): string {
	return `${STREAM_PROXY_PATH}?url=${encodeURIComponent(url)}`;
}

/** A request to a stream host, as telescope makes it: the file, its headers, and its signal. */
export type StreamHostFetch = (
	url: string,
	init: { readonly headers: Readonly<Record<string, string>>; readonly signal: AbortSignal }
) => Promise<Response>;

/**
 * Fetches a stream host's file through the proxy. Of the headers asked for, only `Range` is
 * sent: the proxy sends the playback headers itself and refuses any other.
 */
export const fetchThroughStreamProxy: StreamHostFetch = (url, { headers, signal }) => {
	const range = headers['Range'];
	return fetch(streamProxyUrl(url), {
		headers: range === undefined ? {} : { Range: range },
		signal,
		credentials: 'omit'
	});
};
