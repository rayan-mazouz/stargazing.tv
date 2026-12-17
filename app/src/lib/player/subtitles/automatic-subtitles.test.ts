/**
 * Tests of the language picked automatically when a video starts.
 * @module
 */

import { expect, it } from 'vitest';
import { automaticSubtitleLanguage } from './automatic-subtitles.ts';

it('picks the preferred language, else the audio language’s over audio in another one', () => {
	const elsewhere = { inAudioLanguage: false };
	const inLanguage = { inAudioLanguage: true };
	expect(automaticSubtitleLanguage('fr', elsewhere, 'en')).toBe('fr');
	expect(automaticSubtitleLanguage('fr', inLanguage, 'en')).toBe('fr');
	expect(automaticSubtitleLanguage(undefined, elsewhere, 'en')).toBe('en');
	expect(automaticSubtitleLanguage(undefined, elsewhere, 'es')).toBe('es');
	expect(automaticSubtitleLanguage(undefined, inLanguage, 'en')).toBeUndefined();
	expect(automaticSubtitleLanguage(undefined, undefined, 'en')).toBeUndefined();
});
