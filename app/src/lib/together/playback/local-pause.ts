/**
 * The local pause (AGENTS.md, Player, "Pauses the player didn't command"): in a room, a pause the
 * system made (Android taking the audio focus, headphones unplugged, the picture-in-picture window
 * closed) is the participant's own. It never becomes a request; the room plays on, and the
 * participant is paused out of sync until they act. Room states arriving meanwhile are recorded;
 * a new title or episode is loaded paused; none resumes playback. "Catch up", or pressing play,
 * applies the latest state first; pressing play then asks the room to play only if it is paused,
 * without a position. Pure, so every rule is tested.
 * @module
 */

/** What to do with a room state that arrives. */
export type ArrivingState =
	/** Apply it to the player. */
	| 'apply'
	/** Load its new title or episode, paused, and record the rest. */
	| 'loadPaused'
	/** Record it only: the participant is paused out of sync. */
	| 'record';

/** What a room state arriving does, while `localPause` holds, when it plays another media. */
export function arrivingState(localPause: boolean, otherMedia: boolean): ArrivingState {
	if (!localPause) return 'apply';
	return otherMedia ? 'loadPaused' : 'record';
}

/** What pressing play does in a room. */
export interface PlayPress {
	/** Apply the room's latest state first (it ends a local pause). */
	readonly catchUp: boolean;
	/** Ask the room to play (only while it is paused; such a request carries no position). */
	readonly requestPlay: boolean;
}

/** What pressing play does, while `localPause` holds, when the room is `roomPlaying`. */
export function pressPlay(localPause: boolean, roomPlaying: boolean): PlayPress {
	// A participant paused while the room plays is out of sync either way: catching up resumes it.
	return { catchUp: localPause || roomPlaying, requestPlay: !roomPlaying };
}
