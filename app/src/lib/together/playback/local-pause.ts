/**
 * The local pause (AGENTS.md, Player, "Pauses the player didn't command"): in a room, a pause the
 * system made (Android taking the audio focus, headphones unplugged, the picture-in-picture window
 * closed) is the participant's own. It never becomes a request; the room plays on, and the
 * participant is paused out of sync until they act. Room states arriving meanwhile are recorded;
 * a new title or episode is loaded paused; none resumes playback. "Catch up", or pressing play,
 * applies the latest state first; pressing play then asks the room to play only if it is paused,
 * without a position. Away from the player, a room state opens the player's page only when the
 * room changes its movie or episode. Pure, so every rule is tested.
 * @module
 */

/** What to do with a room state that arrives. */
export type ArrivingState =
	/** Apply it to the player. */
	| 'apply'
	/**
	 * Open the player's page of its movie or episode, which starts where the room is, paused
	 * during a local pause.
	 */
	| 'open'
	/** Record it only: the participant is paused out of sync, or watches nothing of the room's. */
	| 'record';

/** Where a participant stands as a room state arrives. */
export interface Arrival {
	/** A pause the player didn't command holds. */
	readonly localPause: boolean;
	/** The player plays the state's movie or episode. */
	readonly playsRoomMedia: boolean;
	/** The state's movie or episode isn't the one of the state applied before (or there was none). */
	readonly mediaChanged: boolean;
}

/**
 * What a room state arriving does. Another movie or episode opens its page only when the room
 * changes to it (or on joining): a participant who closed the player and browses isn't pulled
 * back by each play, pause or seek, which are recorded until they come back.
 */
export function arrivingState({
	localPause,
	playsRoomMedia,
	mediaChanged
}: Arrival): ArrivingState {
	if (!playsRoomMedia) return mediaChanged ? 'open' : 'record';
	return localPause ? 'record' : 'apply';
}

/** What pressing play does in a room. */
export interface PlayPress {
	/** Apply the room's latest state first (it ends a local pause). */
	readonly catchUp: boolean;
	/** Ask the room to play (such a request carries no position). */
	readonly requestPlay: boolean;
}

/** What pressing play does, while `localPause` holds, when the room is `roomPlaying`. */
export function pressPlay(localPause: boolean, roomPlaying: boolean): PlayPress {
	// Paused out of sync while the room plays: catching up resumes playback, and nothing changes
	// for the others.
	if (localPause) return { catchUp: true, requestPlay: !roomPlaying };
	// Outside a local pause, play always asks: the user's pause may still be on its way to the room
	// (whose state then says it plays), and a play behind it must not be lost. The room makes no
	// state of a play while it plays (`applyChange` in the backend's `room-changes.ts`), so the
	// request costs no message to anyone.
	return { catchUp: false, requestPlay: true };
}
