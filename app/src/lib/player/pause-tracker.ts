/**
 * Tells the pauses the player commanded from those it didn't (AGENTS.md, Player, "Pauses the
 * player didn't command"). The system can pause the `<video>` itself: Android taking the audio
 * focus, headphones unplugged, the picture-in-picture window closed. Such a pause is the
 * participant's own, local pause: in solo playback an ordinary pause, in a room never a request.
 * The end of the video and a source being replaced are no pauses at all, except a pause the player
 * makes as the system would (closing the picture-in-picture window), which is one whenever it comes.
 * @module
 */

/** What a `pause` event of the video was. */
export type PauseCause = 'commanded' | 'uncommanded' | 'notAPause';

/**
 * Counts the pauses the player asked for, and remembers the one it makes as the system would, to
 * recognise each one's `pause` event.
 */
export class PauseTracker {
	#expected = 0;
	#systemPauseExpected = false;

	/**
	 * The player is about to pause the video itself. Call it only when the video plays: pausing a
	 * paused video fires no event, which would leave a pause expected.
	 */
	expectPause(): void {
		this.#expected++;
	}

	/**
	 * The player is about to pause the video as the system would: a pause it didn't command, even
	 * while the source is replaced. Call it only when the video plays, after any pause it asked
	 * for (whose events come first).
	 */
	expectSystemPause(): void {
		this.#systemPauseExpected = true;
	}

	/**
	 * What the `pause` event just fired was: the end of the video (`ended`) is no pause; the pause
	 * made as the system would is uncommanded; otherwise the player replacing the source
	 * (`replacingSource`) is no pause, and a pause is commanded if the player asked for it.
	 */
	classify(event: { readonly ended: boolean; readonly replacingSource: boolean }): PauseCause {
		const commanded = this.#expected > 0;
		const bySystem = !commanded && this.#systemPauseExpected;
		if (commanded) this.#expected--;
		if (bySystem) this.#systemPauseExpected = false;
		if (event.ended) return 'notAPause';
		if (bySystem) return 'uncommanded';
		if (event.replacingSource) return 'notAPause';
		return commanded ? 'commanded' : 'uncommanded';
	}

	/** Forgets the pauses expected: the source was replaced, and its events with it. */
	reset(): void {
		this.#expected = 0;
		this.#systemPauseExpected = false;
	}
}
