/**
 * Tests of the audio menu: the stream playing's own audio first, then the languages only other
 * providers play, each from the best of them.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { playable } from '#lib/streams/fixtures/streams.ts';
import type { PlayableProvider } from '#lib/streams/provider-versions.ts';
import { audioMenu, type AudioMenuInput } from './audio-menu.ts';

/** A playable provider whose stream plays `languages`. */
function provider(
	name: string,
	languages: readonly string[],
	overrides: Partial<Pick<PlayableProvider, 'audio' | 'versionOf' | 'tier'>> = {}
): PlayableProvider {
	const stream = {
		...playable(name, 720),
		audioLanguages: languages,
		englishAudio: languages[0] === undefined || languages[0] === 'en',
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

/** The menu while `playing` plays, with its engine's `tracks`. */
function menuOf(
	playing: PlayableProvider,
	others: readonly PlayableProvider[],
	tracks: AudioMenuInput['tracks'] = [],
	versions: readonly PlayableProvider[] = []
): ReturnType<typeof audioMenu> {
	return audioMenu({
		providers: [playing, ...others],
		stream: playing.stream,
		versions,
		tracks,
		track: tracks[0]?.id,
		audio: 'original'
	});
}

describe('audioMenu', () => {
	it('offers the stream’s own tracks, then each language only another provider plays', () => {
		const menu = menuOf(light, [rigel, betelgeuse], [{ id: 0, name: 'English', language: 'en' }]);
		expect(menu.entries.map(({ label, choice }) => [label, choice])).toEqual([
			['English', { kind: 'track', id: 0, language: 'en' }],
			['French (Betelgeuse)', { kind: 'provider', provider: 'Betelgeuse', language: 'fr' }],
			['Hindi (Rigel)', { kind: 'provider', provider: 'Rigel', language: 'hi' }],
			['Korean (Rigel)', { kind: 'provider', provider: 'Rigel', language: 'ko' }]
		]);
		expect(menu.selected).toBe('track:0');
	});

	it('stands for a stream with a single audio by its language, or its provider', () => {
		const menu = menuOf(betelgeuse, [light]);
		expect(menu.entries.map(({ label }) => label)).toEqual(['French', 'English (Light)']);
		expect(menu.selected).toBe('current');
		const unnamed = menuOf(provider('Nebula', []), [betelgeuse]);
		expect(unnamed.entries.map(({ label }) => label)).toEqual([
			"Nebula's audio",
			'French (Betelgeuse)'
		]);
	});

	it('offers a language from the provider that plays it best', () => {
		const tierOne = provider('Spica', ['fr']);
		expect(menuOf(light, [betelgeuse, tierOne]).entries.map(({ label }) => label)).toEqual([
			'English',
			'French (Spica)'
		]);
	});

	it('offers Vega’s versions as the playing provider’s, without offering them again', () => {
		const vega = provider('Vega', ['ja'], { audio: 'original' });
		const dub = provider('Vega Dub', ['en'], { audio: 'englishDub', versionOf: 'Vega' });
		const menu = menuOf(vega, [dub, light], [], [vega, dub]);
		expect(menu.entries.map(({ label, choice }) => [label, choice])).toEqual([
			['Japanese', { kind: 'version', audio: 'original' }],
			['English', { kind: 'version', audio: 'englishDub' }]
		]);
		expect(menu.selected).toBe('version:original');
	});

	it('shows nothing for a single choice', () => {
		expect(menuOf(light, [provider('Nebula', ['en'])]).entries).toEqual([]);
	});
});
