/**
 * Tests of the languages the player's menus name: the one playing, the one another provider's
 * stream would start on, and whether switching to it changes the language.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { playable } from '#lib/streams/fixtures/streams.ts';
import type { PlayableStream } from '#lib/streams/playable-stream.ts';
import { changedLanguage, playingLanguage, startingLanguage } from './playing-language.ts';

/** A stream of `provider` playing `languages`, starting on the first. */
function stream(provider: string, languages: readonly string[]): PlayableStream {
	return { ...playable(provider, 720), audioLanguages: languages, startLanguage: languages[0] };
}

describe('playingLanguage', () => {
	it('is the track playing’s, else the stream’s start, English when it names none', () => {
		const tracks = [
			{ id: 0, name: 'English', language: 'en' },
			{ id: 1, name: 'French', language: 'fr' }
		];
		expect(playingLanguage(stream('Light', ['en', 'fr']), tracks, 1, 'en')).toBe('fr');
		expect(playingLanguage(stream('Light', ['ko']), [], undefined, undefined)).toBe('ko');
		expect(playingLanguage(stream('Nebula', []), [], undefined, undefined)).toBe('en');
	});

	it('is the language picked before the stream’s tracks are listed, when it plays it', () => {
		const bilingual = stream('Rigel', ['en', 'hi']);
		expect(playingLanguage(bilingual, [], undefined, 'hi')).toBe('hi');
		expect(playingLanguage(bilingual, [], undefined, 'fr')).toBe('en');
	});
});

describe('startingLanguage', () => {
	it('is the language picked when the stream plays it, else its own start', () => {
		const bilingual = stream('Rigel', ['en', 'hi']);
		expect(startingLanguage(bilingual, 'hi')).toBe('hi');
		expect(startingLanguage(bilingual, 'fr')).toBe('en');
		expect(startingLanguage(bilingual, undefined)).toBe('en');
	});
});

describe('changedLanguage', () => {
	it('names the language a switch would play only when it isn’t the one playing', () => {
		expect(changedLanguage(stream('Betelgeuse', ['fr']), 'en', undefined)).toBe('fr');
		expect(changedLanguage(stream('Light', ['en']), 'en', undefined)).toBeUndefined();
		expect(changedLanguage(stream('Nebula', []), 'ja', undefined)).toBe('en');
		expect(changedLanguage(stream('Rigel', ['en', 'fr']), 'fr', 'fr')).toBeUndefined();
	});
});
