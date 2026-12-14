/**
 * Tests of the language picked automatically when a video starts.
 * @module
 */

import { expect, it } from 'vitest';
import { automaticSubtitleLanguage } from './automatic-subtitles.ts';

it('picks the preferred language, else English over audio in another language', () => {
	const original = { englishAudio: false };
	expect(automaticSubtitleLanguage('fr', original)).toBe('fr');
	expect(automaticSubtitleLanguage('fr', { englishAudio: true })).toBe('fr');
	expect(automaticSubtitleLanguage(undefined, original)).toBe('en');
	expect(automaticSubtitleLanguage(undefined, { englishAudio: true })).toBeUndefined();
	expect(automaticSubtitleLanguage(undefined, { englishAudio: undefined })).toBeUndefined();
	expect(automaticSubtitleLanguage(undefined, undefined)).toBeUndefined();
});
