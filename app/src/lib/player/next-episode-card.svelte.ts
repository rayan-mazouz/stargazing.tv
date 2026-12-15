/**
 * The next-episode card (AGENTS.md, Player): it shows from the credits (or 30 s before the end
 * without skip times) while a next episode exists, and either counts down
 * ({@link NEXT_EPISODE_COUNTDOWN} seconds) to play it, offers it only, or plays it at once ("Skip
 * outro"), as `nextEpisodeBehaviour` says. Any input cancels the countdown; the card stays, so a
 * press still plays the next episode. Closing the card keeps it closed until the position goes
 * back before the credits. The rules are in `next-episode.ts`; this holds the card's state and
 * its timer.
 * @module
 */

import type { Seconds } from '#lib/seconds.ts';
import type { SkipRange } from '#lib/streams/skip-times.ts';
import {
	NEXT_EPISODE_COUNTDOWN,
	nextEpisodeBehaviour,
	nextEpisodeCardStart,
	type NextEpisodeRules
} from './next-episode.ts';

/** The card: hidden, or shown with the seconds left before the next episode plays (if counting). */
export type NextEpisodeCardState =
	| { readonly kind: 'hidden' }
	| { readonly kind: 'shown'; readonly secondsLeft: number | undefined };

const HIDDEN: NextEpisodeCardState = { kind: 'hidden' };

/** Where the video stands, as the card needs it. */
export interface CardMoment {
	readonly position: Seconds;
	readonly duration: Seconds | undefined;
	readonly outro: readonly SkipRange[];
}

/** The next-episode card of the current video. */
export class NextEpisodeCard {
	readonly #playNext: () => void;
	#state = $state.raw<NextEpisodeCardState>(HIDDEN);
	/** Closed by the user (or done) since the credits started: stays hidden until before them. */
	#closed = false;
	#timer: ReturnType<typeof setInterval> | undefined;

	/** `playNext` plays the next episode. */
	constructor(playNext: () => void) {
		this.#playNext = playNext;
	}

	get state(): NextEpisodeCardState {
		return this.#state;
	}

	/** Whether the card counts down to the next episode. */
	get counting(): boolean {
		return this.#state.kind === 'shown' && this.#state.secondsLeft !== undefined;
	}

	/** The position moved: shows the card at its moment, hides it before. */
	update(moment: CardMoment, hasNext: boolean, rules: NextEpisodeRules): void {
		const { position, duration, outro } = moment;
		// A video whose length isn't known yet (the element reports 0 before its metadata) has no
		// end to be near: the card waits.
		if (!hasNext || duration === undefined || duration <= 0) {
			this.#hide();
			return;
		}
		if (position < nextEpisodeCardStart(duration, outro)) {
			this.#closed = false;
			this.#hide();
			return;
		}
		if (this.#closed || this.#state.kind === 'shown') return;
		const behaviour = nextEpisodeBehaviour(rules);
		switch (behaviour) {
			case 'playNext':
				this.#closed = true;
				this.#playNext();
				return;
			case 'countdown':
				this.#startCountdown();
				return;
			case 'offer':
				this.#state = { kind: 'shown', secondsLeft: undefined };
				return;
			default: {
				const unhandled: never = behaviour;
				throw new Error(`Unhandled next-episode behaviour: ${String(unhandled)}`);
			}
		}
	}

	/** The video ended: a countdown under way plays the next episode now. */
	ended(): void {
		if (this.counting) this.#finish();
	}

	/** Any input: the countdown stops, the card stays. */
	cancelCountdown(): void {
		if (!this.counting) return;
		clearInterval(this.#timer);
		this.#state = { kind: 'shown', secondsLeft: undefined };
	}

	/** Plays the next episode now (the card's button). */
	playNow(): void {
		this.#finish();
	}

	/** Closes the card until the position goes back before the credits. */
	close(): void {
		this.#closed = true;
		this.#hide();
	}

	/** A new video. */
	reset(): void {
		this.#closed = false;
		this.#hide();
	}

	dispose(): void {
		clearInterval(this.#timer);
	}

	#startCountdown(): void {
		this.#state = { kind: 'shown', secondsLeft: NEXT_EPISODE_COUNTDOWN };
		clearInterval(this.#timer);
		this.#timer = setInterval(() => {
			const { secondsLeft } = this.#state.kind === 'shown' ? this.#state : { secondsLeft: 0 };
			if (secondsLeft === undefined || secondsLeft <= 1) {
				this.#finish();
				return;
			}
			this.#state = { kind: 'shown', secondsLeft: secondsLeft - 1 };
		}, 1000);
	}

	#finish(): void {
		this.#closed = true;
		this.#hide();
		this.#playNext();
	}

	#hide(): void {
		clearInterval(this.#timer);
		this.#state = HIDDEN;
	}
}
