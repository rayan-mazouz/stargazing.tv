/**
 * The visitor's language, for the one page whose address doesn't say it: an invite link
 * (`/together/{code}`) is shared without a language, so an invite opened from elsewhere follows
 * the browser's preferred languages, and moves to its French address when French comes first.
 * Once on the website, the language the visitor picks wins.
 * @module
 */

import { baseLocale, localizeHref, toLocale, type Locale } from './messages/runtime.js';

/** The path of an invite page without a language prefix: the address invite links carry. */
const UNPREFIXED_INVITE_PATH = /^\/together\/[^/]+$/;

/**
 * The first of the website's locales the visitor's languages name, in their order of
 * preference: an exact tag first (`fr`), then its language (`fr` for `fr-CA`).
 *
 * @example
 * preferredLocale(['de-DE', 'fr-CA', 'en']); // 'fr'
 */
export function preferredLocale(languages: readonly string[]): Locale | undefined {
	for (const language of languages) {
		const locale = toLocale(language) ?? toLocale(language.split('-')[0]);
		if (locale !== undefined) return locale;
	}
	return undefined;
}

/**
 * Where an invite link should take a visitor whose browser prefers another language than
 * English: the same invite page under that language's prefix. `undefined` for any other page, a
 * page already in a language, a visitor who came from the website itself (its language switcher
 * leads to the English invite on purpose), or one who prefers English or none of the website's
 * languages.
 *
 * @param url The page's address.
 * @param referrer `document.referrer`: the page the visitor came from, or `''`.
 * @param languages The browser's preferred languages, `navigator.languages`.
 *
 * @example
 * localizedInvitePath(new URL('https://stargazing.tv/together/7KQ2M9XD'), '', ['fr-FR']);
 * // '/fr/together/7KQ2M9XD'
 */
export function localizedInvitePath(
	url: URL,
	referrer: string,
	languages: readonly string[]
): string | undefined {
	if (!UNPREFIXED_INVITE_PATH.test(url.pathname)) return undefined;
	if (URL.canParse(referrer) && new URL(referrer).origin === url.origin) return undefined;
	const locale = preferredLocale(languages);
	if (locale === undefined || locale === baseLocale) return undefined;
	return localizeHref(url.pathname, { locale });
}
