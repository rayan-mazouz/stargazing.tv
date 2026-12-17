/**
 * Tests of the quality menu: the stream playing's qualities, then those only other providers
 * offer, with the language they would play in when it isn't the one playing.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { playable, playableVariant } from '#lib/streams/fixtures/streams.ts';
import type { PlayableVariant } from '#lib/streams/playable-stream.ts';
import type { PlayableProvider } from '#lib/streams/provider-versions.ts';
import { qualityMenu } from './quality-menu.ts';

/** A playable provider whose stream plays `languages`, in `heights`, best first. */
function provider(
	name: string,
	languages: readonly string[],
	heights: readonly number[],
	tier: 1 | 2 = 1
): PlayableProvider {
	const variants = heights.map((height) => ({
		...playableVariant(height),
		url: `https://${name.toLowerCase()}.example.com/${String(height)}.m3u8`
	}));
	const [first] = variants;
	const start: PlayableVariant = first ?? playableVariant(undefined);
	const stream = {
		...playable(name, start.height),
		variants,
		startVariant: start,
		audioLanguages: languages,
		startLanguage: languages[0],
		inAudioLanguage: languages[0] === undefined || languages[0] === 'en',
		tier
	};
	return {
		name,
		audio: undefined,
		versionOf: undefined,
		tier,
		language: undefined,
		status: 'playable',
		stream
	};
}

/** The menu while `playing` plays its best quality, with `picked` the language picked. */
function menuOf(
	playing: PlayableProvider,
	others: readonly PlayableProvider[],
	picked?: string
): ReturnType<typeof qualityMenu> {
	return qualityMenu({
		providers: [playing, ...others],
		stream: playing.stream,
		qualities: playing.stream.variants,
		quality: playing.stream.startVariant,
		tracks: [],
		track: undefined,
		audio: 'original',
		language: picked
	});
}

describe('qualityMenu', () => {
	it('adds the qualities only other providers offer, best first', () => {
		const betelgeuse = provider('Betelgeuse', ['fr'], [720], 2);
		const light = provider('Light', ['en'], [2160, 1080, 720]);
		const nebula = provider('Nebula', ['en'], [1080, 480]);
		const menu = menuOf(betelgeuse, [light, nebula], 'fr');
		expect(menu.entries.map(({ label, choice }) => [label, choice])).toEqual([
			[
				'2160p (English)',
				{ kind: 'provider', provider: 'Light', url: 'https://light.example.com/2160.m3u8' }
			],
			[
				'1080p (English)',
				{ kind: 'provider', provider: 'Light', url: 'https://light.example.com/1080.m3u8' }
			],
			[
				'720p',
				{
					kind: 'variant',
					variant: betelgeuse.stream.variants[0]
				}
			],
			[
				'480p (English)',
				{ kind: 'provider', provider: 'Nebula', url: 'https://nebula.example.com/480.m3u8' }
			]
		]);
		expect(menu.selected).toBe('https://betelgeuse.example.com/720.m3u8');
	});

	it('names no language when the other stream plays the one playing', () => {
		const nebula = provider('Nebula', ['en'], [720]);
		const light = provider('Light', ['en'], [1080]);
		expect(menuOf(nebula, [light]).entries.map(({ label }) => label)).toEqual(['1080p', '720p']);
	});

	it('offers a quality from a provider playing the language playing before a better-ranked one', () => {
		const deneb = provider('Deneb', ['fr'], [720], 2);
		const light = provider('Light', ['en'], [1080]);
		const spica = provider('Spica', ['fr'], [1080], 2);
		const [first] = menuOf(deneb, [light, spica]).entries;
		expect(first?.label).toBe('1080p');
		expect(first?.choice).toEqual({
			kind: 'provider',
			provider: 'Spica',
			url: 'https://spica.example.com/1080.m3u8'
		});
	});

	it('shows nothing before the stream’s qualities are known', () => {
		const light = provider('Light', ['en'], [1080]);
		expect(
			qualityMenu({
				providers: [light],
				stream: light.stream,
				qualities: [],
				quality: undefined,
				tracks: [],
				track: undefined,
				audio: 'original',
				language: undefined
			}).entries
		).toEqual([]);
	});
});
