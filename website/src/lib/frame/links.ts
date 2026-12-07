/**
 * The website's internal links, in the language of the page they are on: each route's path
 * (from SvelteKit's `resolve`, so it is checked against the routes) under the current locale's
 * prefix, and a page's address in another language.
 * @module
 */

import { resolve } from '$app/paths';
import { deLocalizeHref, localizeHref, type Locale } from '#lib/i18n/messages/runtime.js';

/** The pages other pages link to. */
export type PagePath = '/' | '/download';

/** `path` in the current page's language: `/download` on an English page, `/fr/download` on a French one. */
export function localizedPath(path: PagePath): string {
	return localizeHref(resolve(path));
}

/** The path of the page at `pathname` (in any language) in `locale`. */
export function pathInLocale(pathname: string, locale: Locale): string {
	return localizeHref(deLocalizeHref(pathname), { locale });
}

/**
 * The absolute address of the page at `pathname` in `locale`, on `origin`: the canonical and
 * alternate-language links of a page.
 */
export function absoluteUrl(origin: string, pathname: string, locale: Locale): string {
	return new URL(pathInLocale(pathname, locale), origin).href;
}
