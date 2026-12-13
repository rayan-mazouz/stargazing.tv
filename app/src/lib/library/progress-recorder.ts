/**
 * Saves watch progress from the player (AGENTS.md, Library): while a video plays, at most every
 * {@link PROGRESS_SAVE_INTERVAL} seconds, and always when it pauses, ends or closes, and when the
 * page is hidden. Only a video that really played since it opened (the player's `playing`) is
 * saved, so opening one and closing it before it starts never moves its progress, even once the
 * start seek moved its position; nor is a position before {@link STARTED_POSITION} that isn't
 * watched, so a video left at once keeps the progress it had.
 * @module
 */

import type { Clock } from '#lib/clock.ts';
import type { PlayerEvent } from '#lib/player/player-state.svelte.ts';
import type { Seconds } from '#lib/seconds.ts';
import type { SkipSegments } from '#lib/streams/skip-times.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import type { ProgressUpdate } from './library-state.svelte.ts';
import { PROGRESS_SAVE_INTERVAL, reachesWatched, STARTED_POSITION } from './watch-progress.ts';

/** What the recorder reads of the player. */
export interface RecordedPlayer {
	readonly media: StreamMedia | undefined;
	readonly position: Seconds;
	readonly duration: Seconds | undefined;
	readonly skipSegments: SkipSegments;
	onEvent(listener: (event: PlayerEvent) => void): () => void;
}

/** Where the recorder saves progress: the library. */
export interface ProgressSink {
	record(media: StreamMedia, update: ProgressUpdate): void;
}

/** Saves the player's progress into the library. */
export class ProgressRecorder {
	readonly #player: RecordedPlayer;
	readonly #library: ProgressSink;
	readonly #clock: Clock;
	/** The video open, once it has really played since it opened. */
	#played: StreamMedia | undefined;
	/** When progress was last saved, or the video opened, in milliseconds of the clock. */
	#lastSave = 0;

	constructor(player: RecordedPlayer, library: ProgressSink, clock: Clock) {
		this.#player = player;
		this.#library = library;
		this.#clock = clock;
	}

	/** Starts saving the player's progress; returns the function that stops. */
	readonly attach = (): (() => void) =>
		this.#player.onEvent((event) => {
			this.#onEvent(event);
		});

	/** Saves the progress of the video open now: the page is being hidden. */
	readonly save = (): void => {
		this.#save(false);
	};

	#onEvent(event: PlayerEvent): void {
		switch (event.type) {
			case 'opened':
				this.#played = undefined;
				this.#lastSave = this.#clock.now();
				return;
			case 'playing':
				this.#played = this.#player.media;
				return;
			case 'timeUpdated':
				if (this.#clock.now() - this.#lastSave >= PROGRESS_SAVE_INTERVAL * 1000) {
					this.#save(false);
				}
				return;
			case 'paused':
				this.#save(false);
				return;
			case 'closing':
				this.#save(false);
				this.#played = undefined;
				return;
			case 'ended':
				this.#save(true);
				return;
			case 'pausedBySystem':
			case 'subtitlesListed':
			case 'streamStarted':
			case 'failed':
			case 'leftPictureInPicture':
			case 'waitingChanged':
			case 'providersChanged':
				return;
			default: {
				const unhandled: never = event;
				throw new Error(`Unhandled player event: ${String(unhandled)}`);
			}
		}
	}

	#save(ended: boolean): void {
		const media = this.#played;
		const player = this.#player;
		if (media === undefined) return;
		const { position, duration } = player;
		const creditsStart = player.skipSegments.outro.at(-1)?.start;
		const watched = ended || reachesWatched({ position, duration, creditsStart });
		this.#lastSave = this.#clock.now();
		if (!watched && position < STARTED_POSITION) return;
		this.#library.record(media, { position, duration, watched });
	}
}
