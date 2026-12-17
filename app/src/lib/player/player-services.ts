/**
 * What the player state class uses to play: the stream lookup and the skip times and subtitle
 * list fetched beside it, the playback engine, the screen wake lock and the shell's
 * picture-in-picture window. Loaded on demand the
 * first time something plays, so telescope and hls.js never weigh on the first screen; tests
 * replace the whole set.
 * @module
 */

import {
	connectPictureInPicture,
	type PictureInPictureEvent,
	type PictureInPictureWindow
} from '#lib/platform/picture-in-picture.ts';
import { fetchThroughStreamProxy } from '#lib/platform/stream-proxy.ts';
import { keepScreenAwake } from '#lib/platform/screen-wake-lock.ts';
import { failure, type Result } from '#lib/result.ts';
import type { Seconds } from '#lib/seconds.ts';
import { pageMediaSupport } from '#lib/streams/decoding.ts';
import type { PlayableStream } from '#lib/streams/playable-stream.ts';
import type { StreamAudio } from '#lib/streams/stream-audio.ts';
import { ProviderHistory } from '#lib/streams/provider-history.ts';
import { fetchSkipSegments } from '#lib/streams/fetch-skip-times.ts';
import { fetchListedSubtitles } from '#lib/streams/fetch-subtitle-list.ts';
import type { SkipSegments } from '#lib/streams/skip-times.ts';
import { lookUpStreams, type ProviderState, type StreamHints } from '#lib/streams/stream-lookup.ts';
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
	pick(
		excluded: ReadonlySet<string>,
		audio: StreamAudio,
		language: string | undefined,
		languageProvider: string | undefined
	): Promise<Result<PlayableStream, StreamsError>>;
}

/** The services the player state class plays with. */
export interface PlayerServices {
	/** Looks `media` up, its streams starting on `audioLanguage` (the setting's) when they have it. */
	readonly lookUp: (
		media: StreamMedia,
		hints: StreamHints,
		signal: AbortSignal,
		audioLanguage: string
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
		listener: (event: EngineEvent) => void,
		language: string | undefined
	) => PlaybackEngine;
	readonly keepScreenAwake: () => () => void;
	/**
	 * Connects `video` to the shell's picture-in-picture window, with `listener` told what happens
	 * to it; `undefined` where there is none.
	 */
	readonly connectPictureInPicture: (
		video: PlayerVideo,
		listener: (event: PictureInPictureEvent) => void
	) => Promise<PictureInPictureWindow | undefined>;
}

/**
 * The app's services: telescope through the stream proxy, hls.js, the page's wake lock, the
 * shell's picture-in-picture.
 */
export function createPlayerServices(): PlayerServices {
	const history = new ProviderHistory();
	const support = pageMediaSupport();
	return {
		lookUp: async (media, hints, signal, audioLanguage) => {
			if (support === undefined) return failure({ kind: 'unsupported' });
			return lookUpStreams(media, {
				hints,
				signal,
				support,
				history,
				fetch: fetchThroughStreamProxy,
				audioLanguage
			});
		},
		fetchSkipSegments,
		fetchListedSubtitles,
		startEngine: (video, stream, startPosition, listener, language) => {
			if (!(video instanceof HTMLVideoElement)) {
				throw new TypeError('the player plays in a <video> element');
			}
			return startPlaybackEngine(video, stream, startPosition, listener, language);
		},
		keepScreenAwake: () => keepScreenAwake(),
		connectPictureInPicture: async (video, listener) =>
			video instanceof HTMLVideoElement ? connectPictureInPicture(video, listener) : undefined
	};
}
