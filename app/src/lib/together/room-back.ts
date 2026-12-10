/**
 * When Back asks before leaving a watch-together room (AGENTS.md, Android): in a room, a Back that
 * would leave the player's page, or the app itself (Android's Back from the home page), asks
 * first, since either takes the participant out of the room's playback. Any other Back goes on.
 * @module
 */

/** Where Back stands. */
export interface RoomBackState {
	readonly inRoom: boolean;
	readonly onPlayerPage: boolean;
	/** Whether going back now leaves the app. */
	readonly leavesApp: boolean;
}

/** Whether Back asks before going on, in `state`. */
export function backAsksFirst(state: RoomBackState): boolean {
	return state.inRoom && (state.onPlayerPage || state.leavesApp);
}
