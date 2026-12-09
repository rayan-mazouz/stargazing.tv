/**
 * What the player state class uses to play: the stream lookup and the skip times and subtitle
 * list fetched beside it, the playback engine, and the screen wake lock. Loaded on demand the
 * first time something plays, so telescope and hls.js never weigh on the first screen; tests
 * replace the whole set.
 * @module
 */

import { fetchThroughStreamProxy } from '#lib/platform/stream-proxy.ts';
import { keepScreenAwake } from '#lib/platform/screen-wake-lock.ts';
import { failure, type Result } from '#lib/result.ts';
import type { Seconds } from '#lib/seconds.ts';
import { pageMediaSupport } from '#lib/streams/decoding.ts';
import type { PlayableStream } from '#lib/streams/playable-stream.ts';
import { ProviderHistory } from '#lib/streams/provider-history.ts';
import { fetchSkipSegments } from '#lib/streams/fetch-skip-times.ts';
import { fetchListedSubtitles } from '#lib/streams/fetch-subtitle-list.ts';
import type { SkipSegments } from '#lib/streams/skip-times.ts';
import { lookUpStreams, type ProviderState } from '#lib/streams/stream-lookup.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import type { StreamsError } from '#lib/streams/streams-error.ts';
import type { ListedSubtitle } from '#lib/streams/subtitle-sources.ts';
import { startPlaybackEngine, type EngineEvent, type PlaybackEngine } from './playback-engine.ts';

/** What the player reads and drives of its `<video>` element. */
export interface PlayerVideo extends EventTarget {
	readonly paused: boolean;
	readonly ended: boolean;
	readonly duration: number;
	/** What is buffered, as the `<video>` element's `buffered` ranges. */
	readonly buffered: Pick<TimeRanges, 'length' | 'start' | 'end'>;
	currentTime: number;
	playbackRate: number;
	defaultPlaybackRate: number;
	volume: number;
	muted: boolean;
	play(): Promise<void>;
	pause(): void;
}

/** A running stream lookup, as the player uses it (`StreamLookup`). */
export interface StreamSource {
	readonly providers: readonly ProviderState[];
	subscribe(listener: () => void): () => void;
	pick(excluded: ReadonlySet<string>): Promise<Result<PlayableStream, StreamsError>>;
}

/** The services the player state class plays with. */
export interface PlayerServices {
	readonly lookUp: (
		media: StreamMedia,
		runtime: Seconds | undefined,
		signal: AbortSignal
	) => Promise<Result<StreamSource, StreamsError>>;
	readonly fetchSkipSegments: (
		media: StreamMedia,
		signal: AbortSignal
	) => Promise<Result<SkipSegments, StreamsError>>;
	readonly fetchListedSubtitles: (
		media: StreamMedia,
		signal: AbortSignal
	) => Promise<Result<readonly ListedSubtitle[], StreamsError>>;
	readonly startEngine: (
		video: PlayerVideo,
		stream: PlayableStream,
		startPosition: Seconds,
		listener: (event: EngineEvent) => void
	) => PlaybackEngine;
	readonly keepScreenAwake: () => () => void;
	/** Pops `video` out into the system's picture-in-picture window, or brings it back. */
	readonly togglePictureInPicture: (video: PlayerVideo) => Promise<void>;
	/**
	 * Brings `video` back from the system's picture-in-picture window, if it is there. A refusal
	 * leaves it where it is.
	 */
	readonly exitPictureInPicture: (video: PlayerVideo) => Promise<void>;
}

/** The app's services: telescope through the stream proxy, hls.js, the page's wake lock. */
export function createPlayerServices(): PlayerServices {
	const history = new ProviderHistory();
	const support = pageMediaSupport();
	return {
		lookUp: async (media, runtime, signal) => {
			if (support === undefined) return failure({ kind: 'unsupported' });
			return lookUpStreams(media, {
				runtime,
				signal,
				support,
				history,
				fetch: fetchThroughStreamProxy
			});
		},
		fetchSkipSegments,
		fetchListedSubtitles,
		startEngine: (video, stream, startPosition, listener) => {
			if (!(video instanceof HTMLVideoElement)) {
				throw new TypeError('the player plays in a <video> element');
			}
			return startPlaybackEngine(video, stream, startPosition, listener);
		},
		keepScreenAwake: () => keepScreenAwake(),
		togglePictureInPicture: async (video) => {
			if (!(video instanceof HTMLVideoElement)) return;
			if (document.pictureInPictureElement === video) {
				await document.exitPictureInPicture();
			} else if (document.pictureInPictureEnabled) {
				await video.requestPictureInPicture();
			}
		},
		exitPictureInPicture: async (video) => {
			if (!(video instanceof HTMLVideoElement) || document.pictureInPictureElement !== video) {
				return;
			}
			try {
				await document.exitPictureInPicture();
			} catch {
				// Refused (already leaving, through the system's own gesture): nothing to undo.
			}
		}
	};
}
