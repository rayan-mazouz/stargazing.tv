/**
 * Tests of the language picked automatically when a video starts.
 * @module
 */

import { expect, it } from 'vitest';
import { automaticSubtitleLanguage, preferredSubtitleLanguage } from './automatic-subtitles.ts';

const elsewhere = { inAudioLanguage: false };
const inLanguage = { inAudioLanguage: true };

it('picks the preferred language, else the audio language’s over audio in another one', () => {
	const french = { subtitleLanguage: 'fr', animeSubtitleLanguage: 'en' };
	const none = { subtitleLanguage: undefined, animeSubtitleLanguage: 'en' };
	expect(automaticSubtitleLanguage(french, false, elsewhere, 'en')).toBe('fr');
	expect(automaticSubtitleLanguage(french, false, inLanguage, 'en')).toBe('fr');
	expect(automaticSubtitleLanguage(none, false, elsewhere, 'en')).toBe('en');
	expect(automaticSubtitleLanguage(none, false, elsewhere, 'es')).toBe('es');
	expect(automaticSubtitleLanguage(none, false, inLanguage, 'en')).toBeUndefined();
	expect(automaticSubtitleLanguage(none, false, undefined, 'en')).toBeUndefined();
});

it('picks the anime language for an anime, whatever its audio, or none when it is off', () => {
	const spanish = { subtitleLanguage: 'fr', animeSubtitleLanguage: 'es' };
	const off = { subtitleLanguage: 'fr', animeSubtitleLanguage: undefined };
	expect(automaticSubtitleLanguage(spanish, true, inLanguage, 'en')).toBe('es');
	expect(automaticSubtitleLanguage(spanish, true, elsewhere, 'en')).toBe('es');
	expect(automaticSubtitleLanguage(off, true, elsewhere, 'en')).toBeUndefined();
});

it('prefers the anime language for an anime, the other one otherwise', () => {
	const languages = { subtitleLanguage: 'fr', animeSubtitleLanguage: 'es' };
	expect(preferredSubtitleLanguage(languages, true)).toBe('es');
	expect(preferredSubtitleLanguage(languages, false)).toBe('fr');
});
