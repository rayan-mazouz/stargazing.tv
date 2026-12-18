/**
 * Tests of Vega's versions shown as one provider: the provider menu, the version that plays for
 * the audio picked, and the audio menu.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { playable } from './fixtures/streams.ts';
import { audioVersions, providerMenu, versionToPlay } from './provider-versions.ts';
import type { ProviderState } from './stream-lookup.ts';

const light: ProviderState = {
	name: 'Light',
	audio: undefined,
	versionOf: undefined,
	tier: 1,
	language: undefined,
	status: 'playable',
	stream: playable('Light', 1080)
};
const vega: ProviderState = {
	name: 'Vega',
	audio: 'original',
	versionOf: undefined,
	tier: 1,
	language: undefined,
	status: 'playable',
	stream: { ...playable('Vega', 1080), audio: 'original' }
};
const dub: ProviderState = {
	name: 'Vega Dub',
	audio: 'englishDub',
	versionOf: 'Vega',
	tier: 1,
	language: undefined,
	status: 'playable',
	stream: { ...playable('Vega Dub', 1080), audio: 'englishDub' }
};

describe('versionToPlay', () => {
	it('plays the version in the audio picked, or the one that plays', () => {
		const states = [light, vega, dub];
		expect(versionToPlay(states, 'Vega', 'original')?.name).toBe('Vega');
		expect(versionToPlay(states, 'Vega', 'englishDub')?.name).toBe('Vega Dub');
		const noDub: ProviderState = { ...dub, status: 'notFound' };
		expect(versionToPlay([vega, noDub], 'Vega', 'englishDub')?.name).toBe('Vega');
		const noOriginal: ProviderState = { ...vega, status: 'failed' };
		expect(versionToPlay([noOriginal, dub], 'Vega', 'original')?.name).toBe('Vega Dub');
		expect(versionToPlay([noOriginal, noDub], 'Vega', 'original')).toBeUndefined();
		expect(versionToPlay(states, 'Light', 'englishDub')?.name).toBe('Light');
	});
});

describe('providerMenu', () => {
	it('shows Vega once, as its version that tells the most', () => {
		const names = (states: readonly ProviderState[]): string[] =>
			providerMenu(states, 'englishDub').map(({ name, status }) => `${name}: ${status}`);
		expect(names([light, vega, dub])).toEqual(['Light: playable', 'Vega: playable']);
		expect(providerMenu([vega, dub], 'englishDub')[0]).toMatchObject({
			name: 'Vega',
			stream: dub.stream
		});
		const pendingDub: ProviderState = {
			name: 'Vega Dub',
			audio: 'englishDub',
			versionOf: 'Vega',
			tier: 1,
			language: undefined,
			status: 'pending'
		};
		const noOriginal: ProviderState = { ...vega, status: 'notFound' };
		expect(names([noOriginal, pendingDub])).toEqual(['Vega: pending']);
		expect(names([noOriginal, { ...dub, status: 'failed' }])).toEqual(['Vega: notFound']);
	});
});

describe('audioVersions', () => {
	it('offers the versions of the provider playing that play, when several', () => {
		expect(audioVersions([light, vega, dub], 'Vega Dub').map(({ name }) => name)).toEqual([
			'Vega',
			'Vega Dub'
		]);
		expect(audioVersions([light, vega, dub], 'Light')).toEqual([]);
		expect(audioVersions([vega, { ...dub, status: 'pending' }], 'Vega')).toEqual([]);
	});
});
