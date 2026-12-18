/**
 * Tests of the audio menu: the stream playing's own audio and the languages only other providers
 * play, each from the best of them, with its quality when it differs, in the order of their names,
 * each language keeping its place and its entry whichever provider plays it.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { playable } from '#lib/streams/fixtures/streams.ts';
import type { PlayableProvider } from '#lib/streams/provider-versions.ts';
import { audioMenu, type AudioMenuInput } from './audio-menu.ts';

/** A playable provider whose stream plays `languages`, at `height`. */
function provider(
	name: string,
	languages: readonly string[],
	overrides: Partial<Pick<PlayableProvider, 'audio' | 'versionOf' | 'tier'>> = {},
	height = 720
): PlayableProvider {
	const stream = {
		...playable(name, height),
		audioLanguages: languages,
		startLanguage: languages[0],
		inAudioLanguage: languages[0] === undefined || languages[0] === 'en',
		tier: overrides.tier ?? 1,
		audio: overrides.audio
	};
	return {
		name,
		audio: overrides.audio,
		versionOf: overrides.versionOf,
		tier: overrides.tier ?? 1,
		language: undefined,
		status: 'playable',
		stream
	};
}

const light = provider('Light', ['en']);
const rigel = provider('Rigel', ['en', 'hi', 'ko'], { tier: 2 });
const betelgeuse = provider('Betelgeuse', ['fr'], { tier: 2 });

/** The menu while `playing` plays, with its engine's `tracks`, after the user picked `language`. */
function menuOf(
	playing: PlayableProvider,
	others: readonly PlayableProvider[],
	tracks: AudioMenuInput['tracks'] = [],
	versions: readonly PlayableProvider[] = [],
	language?: string
): ReturnType<typeof audioMenu> {
	return audioMenu({
		providers: [playing, ...others],
		stream: playing.stream,
		versions,
		tracks,
		track: tracks[0]?.id,
		quality: playing.stream.startVariant,
		audio: 'original',
		language
	});
}

describe('audioMenu', () => {
	it('offers the stream’s own tracks and each language only another provider plays', () => {
		const menu = menuOf(light, [rigel, betelgeuse], [{ id: 0, name: 'English', language: 'en' }]);
		expect(menu.entries.map(({ label, choice }) => [label, choice])).toEqual([
			['English', { kind: 'track', id: 0, language: 'en' }],
			['French', { kind: 'provider', provider: 'Betelgeuse', language: 'fr' }],
			['Hindi', { kind: 'provider', provider: 'Rigel', language: 'hi' }],
			['Korean', { kind: 'provider', provider: 'Rigel', language: 'ko' }]
		]);
		expect(menu.selected).toBe('language:en');
	});

	it('names the quality of a language elsewhere when it isn’t the one playing', () => {
		const sharper = provider('Betelgeuse', ['fr'], { tier: 2 }, 1080);
		expect(menuOf(light, [sharper]).entries.map(({ label }) => label)).toEqual([
			'English',
			'French (1080p)'
		]);
	});

	it('stands for a stream with a single audio by its language, English when it names none', () => {
		const menu = menuOf(betelgeuse, [light]);
		expect(menu.entries.map(({ label }) => label)).toEqual(['English', 'French']);
		expect(menu.selected).toBe('language:fr');
		const unnamed = menuOf(provider('Nebula', []), [betelgeuse, light]);
		expect(unnamed.entries.map(({ label }) => label)).toEqual(['English', 'French']);
	});

	it('offers a language from the provider that plays it best', () => {
		const tierOne = provider('Spica', ['fr']);
		const [, french] = menuOf(light, [betelgeuse, tierOne]).entries;
		expect(french?.choice).toEqual({ kind: 'provider', provider: 'Spica', language: 'fr' });
	});

	it('offers Vega’s versions as the playing provider’s, without offering them again', () => {
		const vega = provider('Vega', ['ja'], { audio: 'original' });
		const dub = provider('Vega Dub', ['en'], { audio: 'englishDub', versionOf: 'Vega' });
		const menu = menuOf(vega, [dub, light], [], [vega, dub]);
		expect(menu.entries.map(({ label, choice }) => [label, choice])).toEqual([
			['English', { kind: 'version', audio: 'englishDub' }],
			['Japanese', { kind: 'version', audio: 'original' }]
		]);
		expect(menu.selected).toBe('language:ja');
	});

	it('keeps a language picked in its place, with its entry, as its provider takes over', () => {
		const english = { id: 0, name: 'English', language: 'en' };
		const before = menuOf(light, [rigel, betelgeuse], [english]);
		// Betelgeuse just started, its tracks not listed yet, then once they are.
		const starting = menuOf(betelgeuse, [light, rigel], [], [], 'fr');
		const started = menuOf(betelgeuse, [light, rigel], [{ id: 3, name: 'FR', language: 'fr' }]);
		for (const menu of [before, starting, started]) {
			expect(menu.entries.map(({ value, label }) => [value, label])).toEqual([
				['language:en', 'English'],
				['language:fr', 'French'],
				['language:hi', 'Hindi'],
				['language:ko', 'Korean']
			]);
		}
		expect([before.selected, starting.selected, started.selected]).toEqual([
			'language:en',
			'language:fr',
			'language:fr'
		]);
	});

	it('names a stream just started by the language picked, before its tracks are listed', () => {
		const bilingual = provider('Spica', ['en', 'fr']);
		const menu = menuOf(bilingual, [rigel], [], [], 'fr');
		expect(menu.entries.find(({ value }) => value === menu.selected)?.label).toBe('French');
	});

	it('numbers a language’s second track, under an entry of its own', () => {
		const tracks = [
			{ id: 0, name: 'English', language: 'en' },
			{ id: 1, name: 'English', language: 'en' }
		];
		const menu = menuOf(light, [betelgeuse], tracks);
		expect(menu.entries.map(({ value, label }) => [value, label])).toEqual([
			['language:en', 'English 1'],
			['track:1', 'English 2'],
			['language:fr', 'French']
		]);
	});

	it('shows nothing for a single choice', () => {
		expect(menuOf(light, [provider('Nebula', ['en'])]).entries).toEqual([]);
	});
});
