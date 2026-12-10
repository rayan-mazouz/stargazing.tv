/**
 * The local pause (AGENTS.md, Player, "Pauses the player didn't command"): in a room, a pause the
 * system made (Android taking the audio focus, headphones unplugged, the picture-in-picture window
 * closed) is the participant's own. It never becomes a request; the room plays on, and the
 * participant is paused out of sync until they act. Room states arriving meanwhile are recorded;
 * a new title or episode is loaded paused; none resumes playback. "Catch up", or pressing play,
 * applies the latest state first; pressing play then asks the room to play only if it is paused,
 * without a position. Everyone plays the room's movie or episode: an open player switches to it
 * wherever it shows (in picture-in-picture too); with the player closed, a room state opens the
 * player's page only when the room changes its movie or episode. Pure, so every rule is tested.
 * @module
 */

/** What to do with a room state that arrives. */
export type ArrivingState =
	/** Apply it to the player. */
	| 'apply'
	/**
	 * Switch the open player to its movie or episode, in place, which starts where the room is,
	 * paused during a local pause.
	 */
	| 'switch'
	/**
	 * Open the player's page of its movie or episode, which starts where the room is, paused
	 * during a local pause.
	 */
	| 'open'
	/**
	 * Record it only: the participant is paused out of sync, browses with the player closed, or
	 * the player is on its way to the room's movie or episode.
	 */
	| 'record';

/**
 * What the player holds (open, or switching to): nothing (closed), the room's movie or episode
 * (the state's, or the one this participant asked the room for, on its way), or another.
 */
export type PlayerHolding = 'nothing' | 'room' | 'other';

/** Where a participant stands as a room state arrives. */
export interface Arrival {
	/** A pause the player didn't command holds. */
	readonly localPause: boolean;
	/** The player plays the state's movie or episode. */
	readonly playsRoomMedia: boolean;
	readonly holds: PlayerHolding;
	/** The state's movie or episode isn't the one of the last state received (or there was none). */
	readonly mediaChanged: boolean;
}

/**
 * What a room state arriving does. An open player never stays on another movie or episode than
 * the room's: it switches. With the player closed, the room's opens its page only when the room
 * changes to it (or on joining): a participant who closed the player and browses isn't pulled
 * back by each play, pause or seek, which are recorded until they come back.
 */
export function arrivingState({
	localPause,
	playsRoomMedia,
	holds,
	mediaChanged
}: Arrival): ArrivingState {
	if (playsRoomMedia) return localPause ? 'record' : 'apply';
	switch (holds) {
		case 'other':
			return 'switch';
		case 'nothing':
			return mediaChanged ? 'open' : 'record';
		case 'room':
			return 'record';
		default: {
			const unhandled: never = holds;
			return unhandled;
		}
	}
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
