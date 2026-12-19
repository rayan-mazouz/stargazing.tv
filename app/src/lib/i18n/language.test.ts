/**
 * Tests of the interface's language rules: the language a new installation starts in, and the
 * locale dates and numbers are formatted in.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { defaultLanguage, formattingLocale } from './language.ts';

describe('defaultLanguage', () => {
	it.each([
		[['fr-FR'], 'fr'],
		[['fr'], 'fr'],
		[['FR-ca'], 'fr'],
		[['de-DE', 'fr-CH', 'en-US'], 'fr'],
		[['en-GB', 'fr-FR'], 'en'],
		[['de-DE', 'ja'], 'en'],
		[['fra'], 'en'],
		[[], 'en']
	])('%j: %s', (deviceLanguages, expected) => {
		expect(defaultLanguage(deviceLanguages)).toBe(expected);
	});
});

describe('formattingLocale', () => {
	it.each([
		['fr', ['fr-CA', 'en-US'], 'fr-CA'],
		['fr', ['en-US', 'fr-BE'], 'fr-BE'],
		['fr', ['en-US'], 'fr'],
		['en', ['fr-FR', 'en-GB'], 'en-GB'],
		['en', ['en-us'], 'en-US'],
		['en', ['fr-FR'], 'en'],
		['en', ['en-$$'], 'en']
	] as const)('%s on %j: %s', (language, deviceLanguages, expected) => {
		expect(formattingLocale(language, deviceLanguages)).toBe(expected);
	});
});
