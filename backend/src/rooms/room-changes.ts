/**
 * How a request changes the room state (AGENTS.md, Topology and limits): the room applies
 * requests in arrival order, the latest winning, each from where playback stands when it
 * arrives. Pure, so every rule is tested without a room.
 * @module
 */

import {
	expectedPosition,
	sameRoomMedia,
	type RoomChange,
	type RoomState
} from '@stargazing/room-protocol';

/**
 * The state after `change` arrives at `now` (the room's clock), or `undefined` when it changes
 * nothing: a play while playing, or a `firstProvider` once the room has a provider or plays
 * something else.
 */
export function applyChange(
	state: RoomState,
	change: RoomChange,
	now: number
): RoomState | undefined {
	switch (change.kind) {
		case 'play':
			if (state.playing) return undefined;
			return { ...state, playing: true, at: now };
		case 'pause':
			return { ...state, playing: false, position: change.position, at: now };
		case 'seek':
			return { ...state, position: change.position, at: now };
		case 'speed':
			return { ...state, speed: change.speed, position: expectedPosition(state, now), at: now };
		case 'provider':
			return {
				...state,
				provider: change.provider,
				position: expectedPosition(state, now),
				at: now
			};
		case 'firstProvider':
			if (state.provider !== undefined) return undefined;
			if (state.media === undefined || !sameRoomMedia(state.media, change.media)) return undefined;
			return { ...state, provider: change.provider };
		case 'media': {
			const next: RoomState = {
				media: change.media,
				speed: 1,
				playing: change.playing ?? true,
				position: change.position ?? 0,
				at: now
			};
			return change.provider === undefined ? next : { ...next, provider: change.provider };
		}
		default: {
			const unhandled: never = change;
			throw new Error(`Unhandled change: ${String(unhandled)}`);
		}
	}
}
