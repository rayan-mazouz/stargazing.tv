/**
 * Tests of the room state: where playback should stand at a moment of the room's clock, at
 * every speed, and whether two medias are the same.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { MAX_POSITION } from './limits.ts';
import { expectedPosition, sameRoomMedia, type RoomSpeed, type RoomState } from './room-state.ts';

const playing: RoomState = { speed: 1, playing: true, position: 100, at: 1_000_000 };

describe('expectedPosition', () => {
	it('stays at the position while paused', () => {
		expect(expectedPosition({ ...playing, playing: false }, 1_060_000)).toBe(100);
	});

	it('moves with the room clock while playing', () => {
		expect(expectedPosition(playing, 1_002_500)).toBe(102.5);
	});

	const speeds: readonly (readonly [RoomSpeed, number])[] = [
		[0.25, 100.5],
		[0.5, 101],
		[1.5, 103],
		[2, 104]
	];
	it.each(speeds)('moves at speed %d', (speed, position) => {
		expect(expectedPosition({ ...playing, speed }, 1_002_000)).toBe(position);
	});

	it('never moves back for a moment before the state', () => {
		expect(expectedPosition(playing, 999_000)).toBe(100);
	});

	it('never goes beyond the furthest position', () => {
		expect(expectedPosition({ ...playing, position: MAX_POSITION - 1 }, 1_010_000)).toBe(
			MAX_POSITION
		);
	});
});

describe('sameRoomMedia', () => {
	it('compares movies and episodes by their ids', () => {
		const episode = { kind: 'episode', seriesId: 1, season: 1, episode: 2 } as const;
		expect(sameRoomMedia({ kind: 'movie', id: 5 }, { kind: 'movie', id: 5 })).toBe(true);
		expect(sameRoomMedia({ kind: 'movie', id: 5 }, { kind: 'movie', id: 6 })).toBe(false);
		expect(sameRoomMedia(episode, { ...episode })).toBe(true);
		expect(sameRoomMedia(episode, { ...episode, episode: 3 })).toBe(false);
		expect(sameRoomMedia(episode, { kind: 'movie', id: 1 })).toBe(false);
		expect(sameRoomMedia({ kind: 'movie', id: 1 }, episode)).toBe(false);
	});
});
