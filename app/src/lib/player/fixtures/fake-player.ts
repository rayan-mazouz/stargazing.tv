/**
 * A fake `<video>` element and fake player services, for the tests of the player state class
 * and of what drives it.
 * @module
 */

import type {
	PictureInPictureEvent,
	PictureInPicturePlayback
} from '#lib/platform/picture-in-picture.ts';
import { failure, success, type Result } from '#lib/result.ts';
import { seconds, type Seconds } from '#lib/seconds.ts';
import type { PlayableStream, PlayableVariant } from '#lib/streams/playable-stream.ts';
import { NO_SKIP_SEGMENTS } from '#lib/streams/skip-times.ts';
import type { ProviderState } from '#lib/streams/stream-lookup.ts';
import type { StreamsError } from '#lib/streams/streams-error.ts';
import type { EngineEvent } from '../playback-engine.ts';
import type { PlayerServices, PlayerVideo } from '../player-services.ts';

/** A `<video>` element's behaviour, as far as the player uses it. */
export class FakeVideo extends EventTarget implements PlayerVideo {
	paused = true;
	ended = false;
	duration = Number.NaN;
	currentTime = 0;
	playbackRate = 1;
	defaultPlaybackRate = 1;
	volume = 1;
	muted = false;
	ranges: (readonly [number, number])[] = [];
	readonly buffered = {
		length: 0,
		start: (index: number): number => this.ranges[index]?.[0] ?? 0,
		end: (index: number): number => this.ranges[index]?.[1] ?? 0
	};
	/**
	 * While set, the `play` and `pause` events wait for {@link FakeVideo.flushEvents}, as an
	 * element's do: `paused` changes at once, its event comes in a later task.
	 */
	deferEvents = false;
	readonly #deferred: Event[] = [];

	play(): Promise<void> {
		if (this.paused) {
			this.paused = false;
			this.#dispatch(new Event('play'));
		}
		return Promise.resolve();
	}

	pause(): void {
		if (!this.paused) this.systemPause();
	}

	/** The system pauses the video, as Android does when it takes the audio focus. */
	systemPause(): void {
		this.paused = true;
		this.#dispatch(new Event('pause'));
	}

	/** Dispatches the events deferred (see {@link FakeVideo.deferEvents}). */
	flushEvents(): void {
		for (const event of this.#deferred.splice(0)) this.dispatchEvent(event);
	}

	#dispatch(event: Event): void {
		if (this.deferEvents) this.#deferred.push(event);
		else this.dispatchEvent(event);
	}

	/**
	 * The element reloads, as when its source is removed or replaced: paused without a `pause`
	 * event, back at 0 and at its default speed. Its `timeupdate` comes later, as a task.
	 */
	reload(): void {
		this.paused = true;
		this.playbackRate = this.defaultPlaybackRate;
		this.currentTime = 0;
	}

	/** Playback reaches `position`. */
	playTo(position: number): void {
		this.currentTime = position;
		this.dispatchEvent(new Event('timeupdate'));
	}

	/** The video plays to its end. */
	end(): void {
		this.ended = true;
		this.systemPause();
		this.dispatchEvent(new Event('ended'));
	}
}

/** An engine started by the fake services. */
export interface StartedEngine {
	readonly provider: string;
	/** The audio language it was asked to start on. */
	readonly language: string | undefined;
	readonly position: Seconds;
	readonly fail: () => void;
	/** The engine rebuilds the media source after a media error. */
	readonly recover: () => void;
	/** The variants handed to it after it started, in order. */
	readonly variants: (readonly PlayableVariant[])[];
	destroyed: boolean;
}

/**
 * The fake picture-in-picture window: the element's `enterpictureinpicture` and
 * `leavepictureinpicture` events enter and leave it, as the desktop's do.
 */
export interface FakePictureInPicture {
	/** What goes into the window: set before the first video opens. */
	holds: 'video' | 'app';
	/** How many times the video was brought back from the window. */
	exits: number;
	/** What the player told the window, in order. */
	readonly updates: PictureInPicturePlayback[];
	/** Sends `event` to the player, as the shell does. */
	readonly emit: (event: PictureInPictureEvent) => void;
}

/** Fake player services, and what they were asked for. */
export interface FakeServices {
	readonly services: PlayerServices;
	/** The engines started, in order. */
	readonly engines: StartedEngine[];
	/** The signals of the lookups. */
	readonly signals: AbortSignal[];
	/** How many wake locks are held. */
	readonly wakeLocks: { held: number };
	readonly pictureInPicture: FakePictureInPicture;
	/** Replaces the lookups' provider states, telling their listeners. */
	readonly changeProviders: (states: readonly ProviderState[]) => void;
}

/** Fake services: the lookup hands out `streams` in order, skipping failed providers. */
export function fakeServices(
	streams: readonly PlayableStream[],
	lookupError?: StreamsError
): FakeServices {
	const engines: StartedEngine[] = [];
	const signals: AbortSignal[] = [];
	const wakeLocks = { held: 0 };
	let windowListener: ((event: PictureInPictureEvent) => void) | undefined;
	const pictureInPicture: FakePictureInPicture = {
		holds: 'video',
		exits: 0,
		updates: [],
		emit: (event) => {
			windowListener?.(event);
		}
	};
	let providers: readonly ProviderState[] = streams.map((stream) => ({
		name: stream.provider,
		audio: stream.audio,
		versionOf: undefined,
		tier: 1,
		language: undefined,
		status: 'playable',
		stream
	}));
	const listeners = new Set<() => void>();
	const services: PlayerServices = {
		lookUp: (_media, _runtime, signal) => {
			signals.push(signal);
			if (lookupError !== undefined) return Promise.resolve(failure(lookupError));
			return Promise.resolve(
				success({
					get providers() {
						return providers;
					},
					subscribe: (listener) => {
						listeners.add(listener);
						return () => listeners.delete(listener);
					},
					pick: (excluded): Promise<Result<PlayableStream, StreamsError>> => {
						const next = streams.find((stream) => !excluded.has(stream.provider));
						return Promise.resolve(
							next === undefined ? failure({ kind: 'playbackFailed' }) : success(next)
						);
					}
				})
			);
		},
		fetchSkipSegments: () =>
			Promise.resolve(
				success({ ...NO_SKIP_SEGMENTS, intro: [{ start: seconds(30), end: seconds(90) }] })
			),
		fetchListedSubtitles: () => Promise.resolve(failure({ kind: 'network' })),
		startEngine: (video, stream, position, listener: (event: EngineEvent) => void, language) => {
			const engine: StartedEngine = {
				provider: stream.provider,
				position,
				language,
				fail: () => {
					listener({ type: 'failed', reason: 'fatal network error' });
				},
				recover: () => {
					listener({ type: 'recovered' });
				},
				variants: [],
				destroyed: false
			};
			engines.push(engine);
			return {
				setQuality: () => undefined,
				setAudioTrack: () => undefined,
				setVariants: (variants) => {
					engine.variants.push(variants);
				},
				destroy: () => {
					engine.destroyed = true;
					// As hls.js detaching the media does: the element reloads, without its source.
					if (video instanceof FakeVideo) video.reload();
				}
			};
		},
		keepScreenAwake: () => {
			wakeLocks.held++;
			return () => {
				wakeLocks.held--;
			};
		},
		connectPictureInPicture: (video, listener) => {
			windowListener = listener;
			const entered = (): void => {
				listener({ type: 'entered' });
			};
			const left = (): void => {
				listener({ type: 'left' });
			};
			video.addEventListener('enterpictureinpicture', entered);
			video.addEventListener('leavepictureinpicture', left);
			return Promise.resolve({
				holds: pictureInPicture.holds,
				toggle: () => Promise.resolve(),
				exit: () => {
					pictureInPicture.exits++;
					return Promise.resolve();
				},
				update: (playback) => {
					pictureInPicture.updates.push(playback);
				},
				disconnect: () => {
					windowListener = undefined;
					video.removeEventListener('enterpictureinpicture', entered);
					video.removeEventListener('leavepictureinpicture', left);
				}
			});
		}
	};
	const changeProviders = (states: readonly ProviderState[]): void => {
		providers = states;
		for (const listener of listeners) listener();
	};
	return { services, engines, signals, wakeLocks, pictureInPicture, changeProviders };
}

/** Lets the player's promises run. */
export function settle(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}
