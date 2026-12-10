/**
 * Tests of how requests change the room state: each kind of change from where playback stands
 * when it arrives, at speeds other than 1 too, and the requests that change nothing.
 * @module
 */

import type { RoomState } from '@stargazing/room-protocol';
import { describe, expect, it } from 'vitest';
import { applyChange } from './room-changes.ts';

const movie = { kind: 'movie', id: 550 } as const;
const playing: RoomState = {
	media: movie,
	provider: 'Light',
	speed: 2,
	playing: true,
	position: 100,
	at: 10_000
};
const paused: RoomState = { ...playing, playing: false };

describe('applyChange', () => {
	it('plays from where the room is paused, and does nothing while it plays', () => {
		expect(applyChange(paused, { kind: 'play' }, 20_000)).toEqual({
			...paused,
			playing: true,
			at: 20_000
		});
		expect(applyChange(playing, { kind: 'play' }, 20_000)).toBeUndefined();
	});

	it("pauses at the requester's position", () => {
		expect(applyChange(playing, { kind: 'pause', position: 117 }, 20_000)).toEqual({
			...playing,
			playing: false,
			position: 117,
			at: 20_000
		});
	});

	it('seeks, playing or paused as the room was', () => {
		expect(applyChange(playing, { kind: 'seek', position: 5 }, 20_000)).toEqual({
			...playing,
			position: 5,
			at: 20_000
		});
		expect(applyChange(paused, { kind: 'seek', position: 5 }, 20_000)).toEqual({
			...paused,
			position: 5,
			at: 20_000
		});
	});

	it('changes the speed from where playback stands at the old speed', () => {
		// 10 s at 2x since 100 s.
		expect(applyChange(playing, { kind: 'speed', speed: 0.5 }, 15_000)).toEqual({
			...playing,
			speed: 0.5,
			position: 110,
			at: 15_000
		});
	});

	it('changes the provider from where playback stands', () => {
		expect(applyChange(playing, { kind: 'provider', provider: 'Nebula' }, 12_000)).toEqual({
			...playing,
			provider: 'Nebula',
			position: 104,
			at: 12_000
		});
	});

	it('takes the first provider only while the room plays that media without one', () => {
		const withoutProvider: RoomState = {
			media: movie,
			speed: 2,
			playing: true,
			position: 100,
			at: 10_000
		};
		expect(
			applyChange(
				withoutProvider,
				{ kind: 'firstProvider', media: movie, provider: 'Nebula' },
				12_000
			)
		).toEqual({
			...withoutProvider,
			provider: 'Nebula'
		});
		expect(
			applyChange(playing, { kind: 'firstProvider', media: movie, provider: 'Nebula' }, 12_000)
		).toBeUndefined();
		expect(
			applyChange(
				withoutProvider,
				{ kind: 'firstProvider', media: { kind: 'movie', id: 1 }, provider: 'Nebula' },
				12_000
			)
		).toBeUndefined();
	});

	it('starts another media from its start, playing, at normal speed, with no provider', () => {
		const episode = { kind: 'episode', seriesId: 1, season: 1, episode: 2 } as const;
		expect(applyChange(playing, { kind: 'media', media: episode }, 30_000)).toEqual({
			media: episode,
			speed: 1,
			playing: true,
			position: 0,
			at: 30_000
		});
	});

	it('starts another media where and as asked', () => {
		expect(
			applyChange(
				paused,
				{ kind: 'media', media: movie, position: 61, playing: false, provider: 'Polaris' },
				30_000
			)
		).toEqual({
			media: movie,
			provider: 'Polaris',
			speed: 1,
			playing: false,
			position: 61,
			at: 30_000
		});
	});
});
