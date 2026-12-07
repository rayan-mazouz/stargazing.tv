/**
 * What the shell does for the trailer player (`AGENTS.md`, Trailers and Privacy). YouTube's
 * embedded player refuses to play without a web origin in the referrer, and a page served from
 * `app://stargazing` has none: the requests to `www.youtube-nocookie.com`, and only those, carry
 * the website's origin as their `Referer`. The page's session stores no cookie a response sets
 * (the app sets none of its own). When the trailer dialog opens (before its frame loads) and
 * closes, and at start in case the app quit with it open, the shell clears every cookie of the
 * page's session (the player can still set some from script) and the storage of YouTube's and
 * Google's origins, in every context, so the player leaves nothing behind. Clearing again on open
 * catches what the closing player's last requests wrote after the clearing on close.
 * @module
 */

import type { Session } from 'electron';

/** The origin of YouTube's privacy-enhanced player, the one the app frames. */
export const YOUTUBE_EMBED_ORIGIN = 'https://www.youtube-nocookie.com';

/** The website's origin, sent as the referrer of the player's requests. */
export const WEBSITE_REFERRER = 'https://stargazing.tv/';

/**
 * The origins whose storage the player may write: its own, YouTube's, and Google's sign-in and
 * advertising origins its pages can frame. The app's own origin is never one of them.
 */
export const TRAILER_STORAGE_ORIGINS: readonly string[] = [
	YOUTUBE_EMBED_ORIGIN,
	'https://www.youtube.com',
	'https://youtube.com',
	'https://m.youtube.com',
	'https://www.google.com',
	'https://accounts.google.com',
	'https://googleads.g.doubleclick.net',
	'https://static.doubleclick.net'
];

/** The kinds of storage cleared for {@link TRAILER_STORAGE_ORIGINS} (cookies go for every site). */
const TRAILER_STORAGE_TYPES = [
	'backgroundFetch',
	'cache',
	'fileSystems',
	'indexedDB',
	'localStorage',
	'serviceWorkers',
	'webSQL'
] as const;

/** The request headers of a request to the player's origin, with the website as referrer. */
export function withWebsiteReferrer(
	headers: Readonly<Record<string, string>>
): Record<string, string> {
	const kept = Object.entries(headers).filter(([name]) => name.toLowerCase() !== 'referer');
	return { ...Object.fromEntries(kept), Referer: WEBSITE_REFERRER };
}

/** `headers`, the response headers of a request, without `Set-Cookie`. */
export function withoutSetCookie(
	headers: Readonly<Record<string, readonly string[]>>
): Record<string, string[]> {
	const kept = Object.entries(headers).filter(([name]) => name.toLowerCase() !== 'set-cookie');
	return Object.fromEntries(kept.map(([name, values]) => [name, [...values]]));
}

/**
 * Keeps `session` from storing the cookies responses set: it drops `Set-Cookie` from every network
 * response. The app's own `app://` responses set none, and are left out so the stream proxy's
 * segments don't each wait on the main process. Electron keeps one `onHeadersReceived` listener
 * per session, and this is the page's session's only one.
 */
export function refuseResponseCookies(session: Session): void {
	session.webRequest.onHeadersReceived(
		{ urls: ['https://*/*', 'http://*/*'] },
		(details, callback) => {
			const headers = details.responseHeaders;
			callback(headers === undefined ? {} : { responseHeaders: withoutSetCookie(headers) });
		}
	);
}

/** Sends the website's origin as the referrer of every request of `session` to the player. */
export function sendWebsiteReferrer(session: Session): void {
	session.webRequest.onBeforeSendHeaders(
		{ urls: [`${YOUTUBE_EMBED_ORIGIN}/*`] },
		(details, callback) => {
			callback({ requestHeaders: withWebsiteReferrer(details.requestHeaders) });
		}
	);
}

/**
 * Clears what the player left in `session`: every cookie, and the storage of
 * {@link TRAILER_STORAGE_ORIGINS}, whether they wrote it as a frame of the app or on their own.
 */
export async function clearTrailerData(session: Session): Promise<void> {
	await session.clearData({ dataTypes: ['cookies'] });
	await session.clearData({
		dataTypes: [...TRAILER_STORAGE_TYPES],
		origins: [...TRAILER_STORAGE_ORIGINS],
		originMatchingMode: 'origin-in-all-contexts'
	});
}
