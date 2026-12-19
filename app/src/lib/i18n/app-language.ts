/**
 * Applies the "Language" setting. Paraglide's messages ask its runtime for the locale on every
 * call: pointed at the setting, a reactive field of the settings state, every message a template
 * shows (and every formatted date or number, see `format.ts`) follows a change of language at
 * once, without a reload. The page's `lang` follows it too, for screen readers and hyphenation.
 * @module
 */

import type { Language } from './language.ts';
import { overwriteGetLocale } from './messages/runtime.js';

/** Where the interface's language is chosen: the settings state. */
interface LanguageSource {
	readonly language: Language;
}

/** Makes the interface speak `source`'s language, from now on and after each change of it. */
export function followLanguage(source: LanguageSource): void {
	overwriteGetLocale(() => source.language);
}

/**
 * A Svelte attachment for the root layout that keeps `<html lang>` the interface's language,
 * again whenever it changes.
 */
export function attachLanguage(source: LanguageSource): () => void {
	return () => {
		document.documentElement.lang = source.language;
	};
}
