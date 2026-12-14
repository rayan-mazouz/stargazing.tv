/**
 * One opened movie or episode, as the player state class tracks it: what plays it (the services,
 * the stream lookup, the engine), the providers that failed here, and the signal that stops it
 * all. Plain data, never shown: the interface reads the player state class.
 * @module
 */

import type { StreamHints } from '#lib/streams/stream-lookup.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import type { PlaybackEngine } from './playback-engine.ts';
import type { PlayerServices, StreamSource } from './player-services.ts';

/** One opened movie or episode, and everything that plays it. */
export interface PlayerSession {
	/** Aborted when the session ends: stops the lookup and every request of the session. */
	readonly controller: AbortController;
	readonly media: StreamMedia;
	/** What the lookup knows of it besides its ids. */
	readonly hints: StreamHints;
	/** Whether the first stream starts paused. */
	readonly startPaused: boolean;
	/** The providers whose stream failed to play here. */
	readonly failed: Set<string>;
	services: PlayerServices | undefined;
	source: StreamSource | undefined;
	/** Stops listening to the lookup's provider states. */
	stopListening: (() => void) | undefined;
	engine: PlaybackEngine | undefined;
	/** Starts a stream that waits for the `<video>` element to be attached. */
	waiting: (() => void) | undefined;
	/**
	 * The system paused the video while no stream played (looked up, or replaced after one
	 * failed): the next stream starts paused, until the next play.
	 */
	pausedBySystem: boolean;
}

/** A new session of `media`. */
export function createPlayerSession(
	media: StreamMedia,
	hints: StreamHints,
	startPaused: boolean
): PlayerSession {
	return {
		controller: new AbortController(),
		media,
		hints,
		startPaused,
		failed: new Set(),
		services: undefined,
		source: undefined,
		stopListening: undefined,
		engine: undefined,
		waiting: undefined,
		pausedBySystem: false
	};
}

/** The listeners of one kind of event. */
export class EventListeners<Event> {
	readonly #listeners = new Set<(event: Event) => void>();

	/** Adds `listener`; returns the function that removes it. */
	add(listener: (event: Event) => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/** Calls every listener with `event`. */
	emit(event: Event): void {
		for (const listener of this.#listeners) listener(event);
	}
}
