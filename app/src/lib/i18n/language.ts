/**
 * The interface's languages: the ones the message catalog has (`project.inlang/settings.json`),
 * the one a new installation starts in, and the locale dates and numbers are formatted in.
 * @module
 */

import { baseLocale, locales, type Locale } from './messages/runtime.js';

/** A language the interface can show, as a BCP 47 language subtag ("en", "fr"). */
export type Language = Locale;

/** The interface's languages. */
export const LANGUAGES: readonly Language[] = locales;

/** The language subtag of a BCP 47 tag ("fr" for "fr-CA"), in lower case. */
function languageOf(tag: string): string {
	return (tag.split('-')[0] ?? '').toLowerCase();
}

/** The language `tag` names, when the interface has it. */
function interfaceLanguage(tag: string): Language | undefined {
	const language = languageOf(tag);
	return LANGUAGES.find((each) => each === language);
}

/**
 * The language a new installation starts in: the first of the device's languages (in its order
 * of preference, as `navigator.languages` lists them) that the interface has, otherwise English.
 */
export function defaultLanguage(deviceLanguages: readonly string[]): Language {
	for (const tag of deviceLanguages) {
		const language = interfaceLanguage(tag);
		if (language !== undefined) return language;
	}
	return baseLocale;
}

/**
 * The locale dates, runtimes and numbers are formatted in: the interface's language, in the
 * region of the device's first language that is the same language (a Canadian device writes
 * French dates as Canada does, a British one English dates as Britain does), otherwise the
 * language alone.
 */
export function formattingLocale(language: Language, deviceLanguages: readonly string[]): string {
	for (const tag of deviceLanguages) {
		if (languageOf(tag) !== language) continue;
		try {
			const [canonical] = Intl.getCanonicalLocales(tag);
			if (canonical !== undefined) return canonical;
		} catch {
			// A tag `Intl` refuses: the next one, or the language alone.
		}
	}
	return language;
}
