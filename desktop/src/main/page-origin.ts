/**
 * Where the app's pages come from, and how the main process recognizes them: the `app` scheme
 * (`app://stargazing/`) in builds, or Vite's dev server during `just dev`. Every check that asks
 * "is this our page?" (navigation, IPC senders, permissions) goes through {@link originOf}, so
 * they all compare the same thing.
 * @module
 */

/** The privileged scheme that serves the bundled app. */
export const APP_SCHEME = 'app';

/** The host of every `app` URL: one stable origin for IndexedDB and the content security policy. */
export const APP_HOST = 'stargazing';

/** The origin of the bundled app. */
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

/**
 * The origin of `url`, as `scheme://host[:port]`. `URL.origin` is `"null"` for schemes Node
 * doesn't know as special (such as `app:`), so the origin is rebuilt from its parts.
 *
 * @example
 * originOf(new URL('app://stargazing/title/1')); // 'app://stargazing'
 * originOf(new URL('http://localhost:5173/')); // 'http://localhost:5173'
 */
export function originOf(url: URL): string {
	return `${url.protocol}//${url.host}`;
}

/**
 * Whether `text` is a URL of the page origin `pageOrigin` (with no user name or password,
 * which a real page URL never has).
 */
export function isPageUrl(text: string, pageOrigin: string): boolean {
	if (!URL.canParse(text)) return false;
	const url = new URL(text);
	return url.username === '' && url.password === '' && originOf(url) === pageOrigin;
}
