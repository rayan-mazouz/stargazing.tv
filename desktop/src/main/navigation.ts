/**
 * Keeps the window on the app: a navigation of the main frame away from the page's origin, or to
 * the stream proxy (a proxied file must never run as a page), is refused, every new window is
 * refused, and `<webview>` can't be attached. An `https:` link the
 * user follows out of the app (a `target="_blank"` link, or a plain link to another site) opens in
 * the system browser instead. Frames inside the page (the trailer player) navigate within what
 * the content security policy's `frame-src` allows.
 * @module
 */

import type { WebContents } from 'electron';
import { isPageUrl } from './page-origin.ts';
import { STREAM_PROXY_PATH } from './stream-proxy.ts';

/** The longest external link opened: anything longer isn't a link a page should open. */
const MAX_EXTERNAL_LINK_LENGTH = 2048;

/** What happens to a navigation or a new window: stays in the app, opens outside, or nothing. */
export type NavigationDecision = 'stay' | 'openExternally' | 'refuse';

/**
 * Whether `text` is a link to open in the system browser: a parsable `https:` URL with no user
 * name or password, of a reasonable length.
 */
export function isExternalLink(text: string): boolean {
	if (text.length > MAX_EXTERNAL_LINK_LENGTH || !URL.canParse(text)) return false;
	const url = new URL(text);
	return url.protocol === 'https:' && url.username === '' && url.password === '';
}

/**
 * The decision for a navigation of the main frame to `url`: stay when it is the page's own
 * origin (but the stream proxy), open externally when it is an external link, refuse anything
 * else.
 *
 * @example
 * navigationDecision('app://stargazing/title', 'app://stargazing'); // 'stay'
 * navigationDecision('https://www.themoviedb.org/', 'app://stargazing'); // 'openExternally'
 * navigationDecision('file:///etc/passwd', 'app://stargazing'); // 'refuse'
 */
export function navigationDecision(url: string, pageOrigin: string): NavigationDecision {
	if (isPageUrl(url, pageOrigin)) {
		return new URL(url).pathname === STREAM_PROXY_PATH ? 'refuse' : 'stay';
	}
	return isExternalLink(url) ? 'openExternally' : 'refuse';
}

/**
 * The decision for a new window to `url`: the app never opens one, so an external link opens in
 * the system browser and everything else is refused.
 */
export function newWindowDecision(url: string): NavigationDecision {
	return isExternalLink(url) ? 'openExternally' : 'refuse';
}

/**
 * Applies the rules to `contents`.
 *
 * @param pageOrigin The origin the page is served from.
 * @param openExternally Opens a link in the system browser.
 */
export function lockNavigation(
	contents: WebContents,
	pageOrigin: string,
	openExternally: (url: string) => void
): void {
	contents.on('will-navigate', (event) => {
		const decision = navigationDecision(event.url, pageOrigin);
		if (decision === 'stay') return;
		event.preventDefault();
		if (decision === 'openExternally') openExternally(event.url);
	});
	contents.on('will-redirect', (event) => {
		if (event.isMainFrame && !isPageUrl(event.url, pageOrigin)) event.preventDefault();
	});
	contents.setWindowOpenHandler(({ url }) => {
		if (newWindowDecision(url) === 'openExternally') openExternally(url);
		return { action: 'deny' };
	});
	contents.on('will-attach-webview', (event) => {
		event.preventDefault();
	});
}
