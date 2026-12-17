/**
 * The download engine (AGENTS.md, Downloads), the same for both shells, run in the downloads
 * worker: it chooses a stream with the player's rules (verified providers, no placeholders, the
 * best variant this device decodes, the next provider when one can't be read), reads its
 * segment lists (an MP4 file's from its index), then fetches every piece of the file one after
 * the other through the stream proxy, unwraps PNG-wrapped segments, decrypts AES-128 ones, puts
 * the audio track the player starts on first in segments carrying several, rebuilds an MP4
 * file's ranges as fragmented MP4, muxes separate audio into the video (`fragmented-mp4.ts`),
 * and hands each piece to the page to write at its offset, reporting
 * where it stands after each one. A saved point resumes the same provider and quality from the
 * next piece; anything else starts over. Last, the preferred language's subtitles (an anime's own, for
 * Vega's stream) are saved next to the file, as SRT: their failure never fails the download.
 * @module
 */

import type { PlaybackHeaderSet } from '#lib/platform/stream-proxy.ts';
import { failure, success, type Result } from '#lib/result.ts';
import {
	progressiveMediaSegments,
	type MediaFile,
	type MediaSegments
} from '#lib/streams/media-segments.ts';
import type { PlayableStream, PlayableVariant } from '#lib/streams/playable-stream.ts';
import {
	progressiveFileFragment,
	progressiveFileInitSegment,
	segmentWithAudio,
	unwrappedSegment
} from '#lib/streams/segments.ts';
import type { StreamHints } from '#lib/streams/stream-lookup.ts';
import type { StreamAudio } from '#lib/streams/stream-audio.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import type { StreamsError } from '#lib/streams/streams-error.ts';
import {
	MAXIMUM_SUBTITLE_TRIES,
	preferredSources,
	subtitleSources,
	type ListedSubtitle,
	type SubtitleSource
} from '#lib/streams/subtitle-sources.ts';
import { preferredSubtitleLanguage } from '#lib/player/subtitles/automatic-subtitles.ts';
import type { SubtitleFileResult } from '#lib/player/subtitles/subtitle-file.ts';
import type { SubtitleLanguages } from '#lib/player/subtitles/subtitle-style.ts';
import type { DownloadError, DownloadFileError } from './download-error.ts';
import {
	downloadOrder,
	extensionOf,
	resumes,
	sameVariant,
	type DownloadExtension,
	type DownloadLayout,
	type DownloadPiece,
	type ResumePoint,
	type VariantKey
} from './download-order.ts';
import {
	AUDIO_TRACK_ID,
	mergeInitSegments,
	rewriteFragments,
	VIDEO_TRACK_ID
} from './fragmented-mp4.ts';
import type { MediaFetchError } from './media-fetch.ts';
import { srtText } from './subtitle-text.ts';
import { decryptSegment, importSegmentKey } from './segment-decryption.ts';

/** What a download is of. */
export interface DownloadJob {
	readonly media: StreamMedia;
	/** What the lookup knows of it besides its ids: its runtime on TMDB, its number across seasons. */
	readonly hints: StreamHints;
	/**
	 * The subtitles' languages the settings prefer: the one saved beside the file, if any, is the
	 * anime one when the stream downloaded is Vega's (the anime provider's), else the other.
	 */
	readonly subtitles: SubtitleLanguages;
	/** The audio picked for Vega (the "Anime audio" setting): its version in it is fetched first. */
	readonly audio: StreamAudio;
	/**
	 * The "Audio language" setting's language: a stream in it is fetched first, with its audio in
	 * it first.
	 */
	readonly audioLanguage: string;
	/** Where an earlier run of this download stopped, if it did. */
	readonly resume: ResumePoint | undefined;
}

/** What the engine asks of the page: writing the file, and keeping where the download stands. */
export interface DownloadOutput {
	/**
	 * Gets the file ready for a download of `extension`: the one being written when it has that
	 * extension, otherwise a new one (the other is deleted).
	 */
	readonly open: (extension: DownloadExtension) => Promise<Result<undefined, DownloadFileError>>;
	/** Writes `bytes` at `offset`, after cutting the file there. */
	readonly write: (
		offset: number,
		bytes: Uint8Array<ArrayBuffer>
	) => Promise<Result<undefined, DownloadFileError>>;
	/** Saves the subtitles of `language` beside the file. */
	readonly writeSubtitles: (
		language: string,
		text: string
	) => Promise<Result<undefined, DownloadFileError>>;
	/** Where the download stands, and the share of it done, after each piece written. */
	readonly progress: (point: ResumePoint, fraction: number) => void;
}

/** A running stream lookup, as the engine uses it (`StreamLookup`). */
export interface DownloadLookup {
	readonly providers: readonly { readonly name: string }[];
	pick(
		excluded: ReadonlySet<string>,
		audio: StreamAudio
	): Promise<Result<PlayableStream, StreamsError>>;
}

/** What the engine fetches with; tests replace it. */
export interface DownloadServices {
	readonly lookUp: (
		media: StreamMedia,
		hints: StreamHints,
		signal: AbortSignal,
		audioLanguage: string
	) => Promise<Result<DownloadLookup, StreamsError>>;
	readonly fetchMediaSegments: (
		url: string,
		headerSet: PlaybackHeaderSet,
		signal: AbortSignal
	) => Promise<Result<MediaSegments, StreamsError>>;
	readonly fetchMediaFile: (
		file: Pick<MediaFile, 'url' | 'headerSet' | 'byteRange'>,
		signal: AbortSignal
	) => Promise<Result<Uint8Array<ArrayBuffer>, MediaFetchError>>;
	readonly fetchListedSubtitles: (
		media: StreamMedia,
		signal: AbortSignal
	) => Promise<Result<readonly ListedSubtitle[], StreamsError>>;
	readonly fetchSubtitleFile: (
		source: SubtitleSource,
		signal: AbortSignal
	) => Promise<SubtitleFileResult>;
}

/** The stream chosen, its variant, and what its playlists list. */
interface DownloadSource {
	readonly stream: PlayableStream;
	readonly variant: VariantKey;
	readonly video: MediaSegments;
	readonly audio: MediaSegments | undefined;
	readonly layout: DownloadLayout;
}

/** How far the file got: pieces written, its length, fragments numbered. */
interface Written {
	readonly written: number;
	readonly offset: number;
	readonly fragments: number;
}

const NOTHING_WRITTEN: Written = { written: 0, offset: 0, fragments: 0 };

function variantKey(variant: PlayableVariant): VariantKey {
	return { width: variant.width, height: variant.height, bandwidth: variant.bandwidth };
}

/** Each failure of a media fetch, as a download error. */
function mediaError(error: MediaFetchError): DownloadError {
	return error === 'aborted' ? { kind: 'aborted' } : { kind: 'media', error };
}

/** Each failure of the streams module, as a download error. */
function streamError(error: StreamsError): DownloadError {
	return error.kind === 'aborted' ? { kind: 'aborted' } : { kind: 'stream', error };
}

/** Runs one download, from choosing the stream to saving its subtitles. */
export class DownloadRun {
	readonly #job: DownloadJob;
	readonly #output: DownloadOutput;
	readonly #services: DownloadServices;
	readonly #signal: AbortSignal;
	readonly #keys = new Map<string, Promise<Result<CryptoKey, DownloadError>>>();

	constructor(
		job: DownloadJob,
		output: DownloadOutput,
		services: DownloadServices,
		signal: AbortSignal
	) {
		this.#job = job;
		this.#output = output;
		this.#services = services;
		this.#signal = signal;
	}

	/** Downloads the file; settles once it is whole (and its subtitles saved), or failed. */
	async run(): Promise<Result<undefined, DownloadError>> {
		const { media, hints, audioLanguage } = this.#job;
		const lookup = await this.#services.lookUp(media, hints, this.#signal, audioLanguage);
		if (!lookup.ok) return failure(streamError(lookup.error));
		const chosen = await this.#choose(lookup.value);
		if (!chosen.ok) return chosen;
		const { source, from } = chosen.value;
		const opened = await this.#output.open(extensionOf(source.layout));
		if (!opened.ok) return failure({ kind: 'file', error: opened.error });
		let written = await this.#writeFile(source, from);
		// The file being resumed is shorter than where it stopped (removed, or cut): start over.
		if (!written.ok && written.error.kind === 'file' && written.error.error.kind === 'shorter') {
			written = await this.#writeFile(source, NOTHING_WRITTEN);
		}
		if (!written.ok) return written;
		await this.#saveSubtitles(source.stream);
		return this.#signal.aborted ? failure({ kind: 'aborted' }) : success(undefined);
	}

	/**
	 * The stream to download and where to start: the saved point's provider and quality when it
	 * still serves the same segments, otherwise the best stream from the start, moving on to the
	 * next provider while one's playlists can't be read.
	 */
	async #choose(
		lookup: DownloadLookup
	): Promise<Result<{ source: DownloadSource; from: Written }, DownloadError>> {
		const resume = this.#job.resume;
		if (resume !== undefined) {
			const others = lookup.providers.flatMap(({ name }) =>
				name === resume.provider ? [] : [name]
			);
			const picked = await lookup.pick(new Set(others), this.#job.audio);
			const variant = picked.ok
				? picked.value.variants.find((each) => sameVariant(variantKey(each), resume.variant))
				: undefined;
			if (picked.ok && variant !== undefined) {
				const source = await this.#read(picked.value, variant);
				if (
					source.ok &&
					resumes(resume, resume.provider, source.value.variant, source.value.layout)
				) {
					const { written, offset, fragments } = resume;
					return success({ source: source.value, from: { written, offset, fragments } });
				}
			}
			if (this.#signal.aborted) return failure({ kind: 'aborted' });
		}
		const tried = new Set<string>();
		let lastError: DownloadError | undefined;
		for (;;) {
			const picked = await lookup.pick(tried, this.#job.audio);
			if (!picked.ok) {
				// Every stream found was tried: say why the last one couldn't be read.
				if (lastError !== undefined && picked.error.kind === 'playbackFailed') {
					return failure(lastError);
				}
				return failure(streamError(picked.error));
			}
			const source = await this.#read(picked.value, picked.value.startVariant);
			if (source.ok) return success({ source: source.value, from: NOTHING_WRITTEN });
			if (source.error.kind === 'aborted') return source;
			lastError = source.error;
			tried.add(picked.value.provider);
		}
	}

	/**
	 * Reads the segment lists of `variant` of `stream` (and of its separate audio); an MP4 file's
	 * come from its index.
	 */
	async #read(
		stream: PlayableStream,
		variant: PlayableVariant
	): Promise<Result<DownloadSource, DownloadError>> {
		const file = stream.progressiveFile;
		const [video, audio] = await Promise.all([
			file === undefined
				? this.#services.fetchMediaSegments(variant.url, stream.headerSet, this.#signal)
				: Promise.resolve(success(progressiveMediaSegments(file, stream.headerSet))),
			variant.audioPlaylistUrl === undefined
				? Promise.resolve(success(undefined))
				: this.#services.fetchMediaSegments(
						variant.audioPlaylistUrl,
						stream.headerSet,
						this.#signal
					)
		]);
		if (!video.ok) return failure(streamError(video.error));
		if (!audio.ok) return failure(streamError(audio.error));
		// Separate audio is muxed as fragmented MP4: both tracks need their init segment.
		if (
			audio.value !== undefined &&
			(video.value.initSegment === undefined || audio.value.initSegment === undefined)
		) {
			return failure({ kind: 'unreadableMedia' });
		}
		const durations = (segments: MediaSegments): number[] =>
			segments.segments.map((segment) => segment.duration);
		return success({
			stream,
			variant: variantKey(variant),
			video: video.value,
			audio: audio.value,
			layout: {
				init: video.value.initSegment !== undefined,
				video: durations(video.value),
				audio: audio.value === undefined ? undefined : durations(audio.value)
			}
		});
	}

	/** Writes every piece of the file after those `from` says are there. */
	async #writeFile(
		source: DownloadSource,
		from: Written
	): Promise<Result<undefined, DownloadError>> {
		const order = downloadOrder(source.layout);
		let { written, offset, fragments } = from;
		const point = (): ResumePoint => ({
			provider: source.stream.provider,
			variant: source.variant,
			extension: extensionOf(source.layout),
			videoSegments: source.layout.video.length,
			audioSegments: source.layout.audio?.length ?? 0,
			written,
			offset,
			fragments
		});
		// Starting over: the point saved before the first write is this one's, so a pause never
		// resumes another provider's (or another run's) point onto these bytes.
		if (written === 0) this.#output.progress(point(), 0);
		for (const piece of order.slice(written)) {
			const bytes = await this.#pieceBytes(source, piece, fragments + 1);
			if (!bytes.ok) return bytes;
			const saved = await this.#output.write(offset, bytes.value.bytes);
			if (!saved.ok) return failure({ kind: 'file', error: saved.error });
			if (this.#signal.aborted) return failure({ kind: 'aborted' });
			written += 1;
			offset += bytes.value.bytes.byteLength;
			fragments += bytes.value.fragments;
			this.#output.progress(point(), written / order.length);
		}
		return success(undefined);
	}

	/**
	 * The bytes of `piece` as the file holds them, and how many fragments they number (separate
	 * audio only; the muxed fragments are numbered from `sequenceNumber`).
	 */
	async #pieceBytes(
		source: DownloadSource,
		piece: DownloadPiece,
		sequenceNumber: number
	): Promise<Result<{ bytes: Uint8Array<ArrayBuffer>; fragments: number }, DownloadError>> {
		const { video, audio } = source;
		const file = source.stream.progressiveFile;
		if (file !== undefined) {
			if (piece.kind === 'init') {
				return success({ bytes: new Uint8Array(progressiveFileInitSegment(file)), fragments: 0 });
			}
			const segment = video.segments[piece.index];
			const bytes = await this.#fileBytes(segment);
			if (!bytes.ok) return bytes;
			const fragment = progressiveFileFragment(
				file,
				segment?.byteRange?.offset ?? 0,
				bytes.value.buffer,
				sequenceNumber
			);
			return fragment === undefined
				? failure({ kind: 'unreadableMedia' })
				: success({ bytes: new Uint8Array(fragment), fragments: 1 });
		}
		if (piece.kind === 'init') {
			const videoInit = await this.#fileBytes(video.initSegment);
			if (!videoInit.ok || audio === undefined) {
				return videoInit.ok ? success({ bytes: videoInit.value, fragments: 0 }) : videoInit;
			}
			const audioInit = await this.#fileBytes(audio.initSegment);
			if (!audioInit.ok) return audioInit;
			const merged = mergeInitSegments(videoInit.value, audioInit.value);
			return merged.ok
				? success({ bytes: merged.value, fragments: 0 })
				: failure({ kind: merged.error });
		}
		const track = piece.kind === 'video' ? video : audio;
		const fetched = await this.#fileBytes(track?.segments[piece.index]);
		const bytes = fetched.ok ? this.#withStartAudio(source.stream, fetched.value) : fetched;
		if (!bytes.ok || audio === undefined) {
			return bytes.ok ? success({ bytes: bytes.value, fragments: 0 }) : bytes;
		}
		const trackId = piece.kind === 'video' ? VIDEO_TRACK_ID : AUDIO_TRACK_ID;
		const rewritten = rewriteFragments(bytes.value, trackId, sequenceNumber);
		return rewritten.ok ? success(rewritten.value) : failure({ kind: rewritten.error });
	}

	/**
	 * A segment with the audio track the player starts on (the audio language's when carried, else
	 * English's) first, when the stream's segments carry several; the others stay in the file after
	 * it.
	 */
	#withStartAudio(
		stream: PlayableStream,
		bytes: Uint8Array<ArrayBuffer>
	): Result<Uint8Array<ArrayBuffer>, DownloadError> {
		const track = stream.startMuxedAudio;
		// The segments list their first track first already.
		if (track === undefined || track === 0) return success(bytes);
		const selected = segmentWithAudio(bytes.buffer, track);
		return selected === undefined
			? failure({ kind: 'unreadableMedia' })
			: success(new Uint8Array(selected));
	}

	/** A file of the stream as written: fetched, unwrapped from its PNG, decrypted. */
	async #fileBytes(
		file: MediaFile | undefined
	): Promise<Result<Uint8Array<ArrayBuffer>, DownloadError>> {
		if (file === undefined) return failure({ kind: 'unreadableMedia' });
		const fetched = await this.#services.fetchMediaFile(file, this.#signal);
		if (!fetched.ok) return failure(mediaError(fetched.error));
		// Polaris wraps every file in a PNG image; any other file comes back as it is.
		const unwrapped = unwrappedSegment(fetched.value.buffer);
		if (unwrapped === undefined) return failure({ kind: 'unreadableMedia' });
		const data = new Uint8Array(unwrapped);
		if (file.key === undefined) return success(data);
		const key = await this.#key(file.key.url, file.headerSet);
		if (!key.ok) return key;
		const plain = await decryptSegment(data, key.value, file.key.iv);
		return plain.ok ? plain : failure({ kind: 'undecryptable' });
	}

	/** The key at `url`, on a host needing the headers of `headerSet`, fetched once per run. */
	#key(url: string, headerSet: PlaybackHeaderSet): Promise<Result<CryptoKey, DownloadError>> {
		let key = this.#keys.get(url);
		if (key === undefined) {
			key = this.#services
				.fetchMediaFile({ url, headerSet, byteRange: undefined }, this.#signal)
				.then(async (bytes) => {
					if (!bytes.ok) return failure(mediaError(bytes.error));
					const imported = await importSegmentKey(bytes.value);
					return imported === undefined ? failure({ kind: 'undecryptable' }) : success(imported);
				});
			this.#keys.set(url, key);
		}
		return key;
	}

	/**
	 * Saves the preferred language's subtitles beside the file, when there are any: the player's
	 * pick first (the language's best file), then the next files of the language while one can't
	 * be read, {@link MAXIMUM_SUBTITLE_TRIES} at most.
	 */
	async #saveSubtitles(stream: PlayableStream): Promise<void> {
		const { media, subtitles } = this.#job;
		const subtitleLanguage = preferredSubtitleLanguage(subtitles, stream.preferred);
		if (subtitleLanguage === undefined) return;
		const listed = await this.#services.fetchListedSubtitles(media, this.#signal);
		const sources = subtitleSources(stream.captions, listed.ok ? listed.value : []);
		const candidates = preferredSources(sources, subtitleLanguage);
		for (const source of candidates.slice(0, MAXIMUM_SUBTITLE_TRIES)) {
			const cues = await this.#services.fetchSubtitleFile(source, this.#signal);
			if (this.#signal.aborted) return;
			if (cues.ok) {
				// A file that can't be written leaves the video without subtitles, nothing more.
				await this.#output.writeSubtitles(subtitleLanguage, srtText(cues.value));
				return;
			}
		}
	}
}
