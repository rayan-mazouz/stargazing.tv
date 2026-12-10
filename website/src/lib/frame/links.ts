/**
 * The website's internal links, in the language of the page they are on: each route's path
 * (from SvelteKit's `resolve`, so it is checked against the routes) under the current locale's
 * prefix (none for English, the website's one language), and a page's absolute address.
 * @module
 */

import { resolve } from '$app/paths';
import { localizeHref } from '#lib/i18n/messages/runtime.js';

/** The pages other pages link to. */
export type PagePath = '/' | '/download';

/** `path` in the current page's language: `/download` in English. */
export function localizedPath(path: PagePath): string {
	return localizeHref(resolve(path));
}

/** The absolute address of the page at `pathname`, on `origin`: a page's canonical link. */
export function absoluteUrl(origin: string, pathname: string): string {
	return new URL(pathname, origin).href;
}
