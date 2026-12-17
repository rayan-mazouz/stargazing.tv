/**
 * The playback engine: hls.js on Media Source Extensions, playing one provider's stream in the
 * player's `<video>`. Its worker is served from the app's own files (`worker-src 'self'`), every
 * request goes through the stream proxy (`proxy-loader.ts`), and the built-in subtitle, caption
 * and DRM handling is off (subtitles are our own overlay). An MP4 file (Capella's) plays as the
 * HLS its index describes; the audio tracks a stream's segments carry (Rigel's) are its audio
 * tracks, the one chosen put first in every segment. Adaptive switching is off: the engine
 * starts at the stream's start variant and changes quality only when asked, so it never lowers
 * the quality on its own; a level hls.js moves to by itself (after a load error) fails the stream
 * instead. A media error (hls.js's, or the `<video>` element's) is recovered once, by rebuilding
 * the media source, and reported for the player to resume; any other fatal error is reported
 * once, for the player to try another provider. Loaded on demand with the player.
 * @module
 */

import Hls, { ErrorTypes, Events, FetchLoader, LoaderContextType, type HlsConfig } from 'hls.js';
import hlsWorkerUrl from 'hls.js/dist/hls.worker.js?url';
import { streamProxyUrl } from '#lib/platform/stream-proxy.ts';
import type { Seconds } from '#lib/seconds.ts';
import {
	languageOf,
	type PlayableStream,
	type PlayableVariant
} from '#lib/streams/playable-stream.ts';
import {
	progressiveFileFragment,
	progressiveFileInitSegment,
	progressiveFilePlaylist,
	segmentWithAudio,
	unwrappedSegment
} from '#lib/streams/segments.ts';
import { proxyLoaderClass, type LoaderFile, type ProxyLoaderOptions } from './proxy-loader.ts';
import { qualityOptions, type QualityOption } from './quality-levels.ts';

/**
 * How much already-played video stays buffered, in seconds: enough to seek back a little without
 * refetching, while keeping memory bounded on cheap devices over a long movie.
 */
const BACK_BUFFER_SECONDS = 60;

/** An audio track of the stream (Light serves several on some titles: commentaries). */
export interface AudioTrack {
	readonly id: number;
	readonly name: string;
	/** RFC 5646, when the playlist says. */
	readonly language: string | undefined;
}

/** What the engine tells the player. */
export type EngineEvent =
	| {
			readonly type: 'qualities';
			readonly options: readonly QualityOption[];
			readonly current: PlayableVariant | undefined;
	  }
	| {
			readonly type: 'audioTracks';
			readonly tracks: readonly AudioTrack[];
			readonly current: number | undefined;
	  }
	/**
	 * The media source was rebuilt after a media error: the `<video>` element was reloaded (paused
	 * without a `pause` event, back at normal speed), and loading resumes where it stood.
	 */
	| { readonly type: 'recovered' }
	/** The stream can't play (or no longer plays) here: try another provider. */
	| { readonly type: 'failed'; readonly reason: string };

/** A running engine. */
export interface PlaybackEngine {
	/** Switches to `variant`, at the current position. */
	setQuality(variant: PlayableVariant): void;
	/** Switches to the audio track `id`. */
	setAudioTrack(id: number): void;
	/**
	 * Takes the stream's variants anew, once more of them were checked (probed after the stream
	 * started): the qualities follow. Every variant given before is among them.
	 */
	setVariants(variants: readonly PlayableVariant[]): void;
	/** Stops loading, releases the media source and every listener. */
	destroy(): void;
}

/**
 * What the loader does with `stream`'s files: an MP4 file's playlist and init segment made from its
 * index, and each of its ranges rebuilt as a fragment; segments unwrapped from their PNG images;
 * the muxed audio track `muxedTrack()` says put first.
 */
function streamFiles(
	stream: PlayableStream,
	muxedTrack: () => number | undefined
): Pick<ProxyLoaderOptions, 'segmentData' | 'localFile'> {
	const file = stream.progressiveFile;
	if (file !== undefined) {
		let initSegment: ArrayBuffer | undefined;
		const isFile = ({ url }: LoaderFile): boolean => url === stream.playlistUrl;
		return {
			localFile: (request) => {
				if (!isFile(request)) return undefined;
				if (request.type !== LoaderContextType.MEDIA_FRAGMENT) return progressiveFilePlaylist(file);
				// The playlist's `#EXT-X-MAP` is the file's index, from its first byte.
				if (request.rangeStart !== 0) return undefined;
				initSegment ??= progressiveFileInitSegment(file);
				return initSegment.slice(0);
			},
			segmentData: (data, request) =>
				request.rangeStart === undefined
					? undefined
					: progressiveFileFragment(file, request.rangeStart, data)
		};
	}
	const unwrap = stream.segmentsWrappedInPng;
	if (!unwrap && stream.muxedAudio.length === 0)
		return { segmentData: undefined, localFile: undefined };
	return {
		localFile: undefined,
		segmentData: (data) => {
			const unwrapped = unwrap ? unwrappedSegment(data) : data;
			const track = muxedTrack();
			// The segments list their first track first already.
			if (unwrapped === undefined || track === undefined || track === 0) return unwrapped;
			return segmentWithAudio(unwrapped, track);
		}
	};
}

/**
 * The engine's configuration for `stream`, starting at `startPosition`, with the muxed audio
 * track `muxedTrack()` says.
 */
function configurationFor(
	stream: PlayableStream,
	startPosition: Seconds,
	muxedTrack: () => number | undefined
): Partial<HlsConfig> {
	return {
		autoStartLoad: false,
		startPosition,
		// hls.js would otherwise turn adaptive switching back on after a load error.
		preserveManualLevelOnError: true,
		enableWorker: true,
		workerPath: hlsWorkerUrl,
		loader: proxyLoaderClass(FetchLoader, {
			proxyUrl: (url) => streamProxyUrl(url, stream.headerSet),
			...streamFiles(stream, muxedTrack)
		}),
		capLevelToPlayerSize: false,
		capLevelOnFPSDrop: false,
		backBufferLength: BACK_BUFFER_SECONDS,
		enableWebVTT: false,
		enableIMSC1: false,
		enableCEA708Captions: false,
		renderTextTracksNatively: false,
		enableDateRangeMetadataCues: false,
		enableEmsgMetadataCues: false,
		enableID3MetadataCues: false,
		emeEnabled: false
	};
}

/**
 * Starts playing `stream` in `video` from `startPosition`, at its start variant, on its audio
 * track in `language` (the one the user picked in the player) when it has one, otherwise its own
 * start track. `listener` hears of the qualities, the audio tracks, a recovery and a fatal
 * failure.
 */
export function startPlaybackEngine(
	video: HTMLVideoElement,
	stream: PlayableStream,
	startPosition: Seconds,
	listener: (event: EngineEvent) => void,
	language?: string
): PlaybackEngine {
	/** The muxed audio track playing (see `PlayableStream.muxedAudio`). */
	let muxedTrack =
		stream.muxedAudio.find((track) => language !== undefined && track.language === language)
			?.index ?? stream.startMuxedAudio;
	const hls = new Hls(configurationFor(stream, startPosition, () => muxedTrack));
	let variants = stream.variants;
	let options: readonly QualityOption[] = [];
	/** The variant chosen (the start variant, or the user's), the only one hls.js may load. */
	let chosen: PlayableVariant | undefined;
	let recoveredMediaError = false;
	let failed = false;

	const fail = (reason: string): void => {
		if (failed) return;
		failed = true;
		hls.stopLoad();
		listener({ type: 'failed', reason });
	};
	const levelUrlOf = (variant: PlayableVariant | undefined): string | undefined => {
		const option = options.find((each) => each.variant.url === variant?.url);
		return option === undefined ? undefined : hls.levels[option.level]?.uri;
	};
	const matchLevels = (): void => {
		const levels = hls.levels.map((level) => ({ url: level.uri, bitrate: level.bitrate }));
		options = qualityOptions(levels, variants);
	};
	const currentVariant = (): PlayableVariant | undefined =>
		options.find((option) => option.level === hls.currentLevel)?.variant;
	let audioChosen = false;
	/**
	 * Starts on the track in `language` when the stream has one, otherwise on the audio the variant
	 * plays by default (English when the stream has it, see `PlayableVariant.audioPlaylistUrl`),
	 * not the one the playlist marks: once, before the user may choose another.
	 */
	const chooseAudio = (): void => {
		if (audioChosen) return;
		audioChosen = true;
		const wanted = (chosen ?? stream.startVariant).audioPlaylistUrl;
		const track =
			hls.audioTracks.find(({ lang }) => language !== undefined && languageOf(lang) === language) ??
			hls.audioTracks.find(({ url }) => url === wanted);
		if (track !== undefined && track.id !== hls.audioTrack) hls.audioTrack = track.id;
	};
	const reportAudioTracks = (): void => {
		if (stream.muxedAudio.length > 0) {
			listener({
				type: 'audioTracks',
				tracks: stream.muxedAudio.map(({ index, language }) => ({ id: index, name: '', language })),
				current: muxedTrack
			});
			return;
		}
		listener({
			type: 'audioTracks',
			tracks: hls.audioTracks.map(({ id, name, lang }) => ({ id, name, language: lang })),
			current: hls.audioTrack < 0 ? undefined : hls.audioTrack
		});
	};
	const recoverOrFail = (reason: string): void => {
		if (failed) return;
		if (recoveredMediaError) {
			fail(reason);
			return;
		}
		// A decoding hiccup: rebuilding the media source once often gets past it.
		recoveredMediaError = true;
		hls.recoverMediaError();
		listener({ type: 'recovered' });
	};
	const onVideoError = (): void => {
		recoverOrFail(`media element error ${String(video.error?.code)}`);
	};

	hls.on(Events.MANIFEST_PARSED, () => {
		matchLevels();
		const start =
			options.find((option) => option.variant.url === stream.startVariant.url) ?? options[0];
		if (start === undefined) {
			fail('hls.js offers none of the playable variants');
			return;
		}
		chosen = start.variant;
		// A manual level turns adaptive switching off for good.
		hls.loadLevel = start.level;
		hls.startLoad(startPosition);
		listener({ type: 'qualities', options, current: start.variant });
		if (stream.muxedAudio.length > 0) reportAudioTracks();
	});
	hls.on(Events.LEVEL_SWITCHING, (_event, data) => {
		// hls.js moves to another level by itself only after errors: never lower the quality, nor
		// load a variant this device may not decode.
		if (data.uri !== levelUrlOf(chosen)) fail(`hls.js switched to level ${String(data.level)}`);
	});
	hls.on(Events.LEVELS_UPDATED, () => {
		// hls.js removed a level (a codec or key error): the menu's indexes move with it.
		matchLevels();
		if (levelUrlOf(chosen) === undefined) {
			fail('hls.js removed the chosen level');
			return;
		}
		listener({ type: 'qualities', options, current: currentVariant() ?? chosen });
	});
	hls.on(Events.LEVEL_SWITCHED, () => {
		listener({ type: 'qualities', options, current: currentVariant() });
	});
	hls.on(Events.AUDIO_TRACKS_UPDATED, () => {
		chooseAudio();
		reportAudioTracks();
	});
	hls.on(Events.AUDIO_TRACK_SWITCHED, reportAudioTracks);
	hls.on(Events.ERROR, (_event, data) => {
		if (!data.fatal) return;
		const reason = `${data.type}: ${data.details}`;
		if (data.type === ErrorTypes.MEDIA_ERROR) recoverOrFail(reason);
		else fail(reason);
	});
	// hls.js only logs the element's own errors (a decoder failing): they are media errors too.
	video.addEventListener('error', onVideoError);

	hls.attachMedia(video);
	hls.loadSource(stream.playlistUrl);

	return {
		setQuality(variant) {
			const option = options.find((each) => each.variant.url === variant.url);
			if (option === undefined || failed) return;
			chosen = option.variant;
			// Switches now, flushing the buffer; the video keeps its position.
			hls.currentLevel = option.level;
		},
		setAudioTrack(id) {
			if (failed) return;
			if (stream.muxedAudio.length === 0) {
				hls.audioTrack = id;
				return;
			}
			const option = options.find((each) => each.variant.url === chosen?.url);
			if (option === undefined || id === muxedTrack) return;
			if (!stream.muxedAudio.some(({ index }) => index === id)) return;
			muxedTrack = id;
			// Reloads the chosen quality at the current position, flushing the buffer: every segment
			// from here comes with the track first.
			hls.currentLevel = option.level;
			reportAudioTracks();
		},
		setVariants(updated) {
			if (updated === variants) return;
			variants = updated;
			// Before the manifest is parsed, its levels are matched with these then.
			if (failed || chosen === undefined) return;
			matchLevels();
			listener({ type: 'qualities', options, current: currentVariant() ?? chosen });
		},
		destroy() {
			failed = true;
			video.removeEventListener('error', onVideoError);
			// Removes every listener, detaches the media (revoking the media source) and stops
			// the worker.
			hls.destroy();
		}
	};
}
