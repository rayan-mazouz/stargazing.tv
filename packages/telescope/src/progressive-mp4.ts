/**
 * Progressive MP4 files played as fragmented-MP4 HLS. Some providers serve a whole movie or
 * episode as one "fast start" MP4 (`ftyp`, `moov`, then `mdat`), which a player built on hls.js
 * can't play as it is. Its index (`moov`) is read once; then a generated media playlist lists the
 * file's fragments as byte ranges of the file itself, an init segment is synthesized from the
 * index, and each fragment's bytes, once fetched, are rewritten as `moof` and `mdat`.
 *
 * Only the first H.264 or HEVC video track and the first AAC audio track are kept.
 *
 * @module
 */
import { HEVC_SAMPLE_ENTRIES } from './hevc.ts';
import { describeUrl } from './http.ts';
import type { AudioFormat, VideoFormat } from './media-format.ts';
import { readBoxes, readBoxHeader, requireBox } from './mp4-boxes.ts';
import {
	writeInitSegment,
	writeMediaSegment,
	type FragmentedTrack,
	type FragmentRun
} from './mp4-fragment-writer.ts';
import { parseInitSegment } from './mp4-init.ts';
import {
	readMovieHeader,
	readTrack,
	readTrackKind,
	type Mp4Track,
	type SampleTable
} from './mp4-sample-tables.ts';
import { failure, success, type Result } from './result.ts';
import { toHttpsUrl } from './schemas.ts';
import { readStreamHostFile, type StreamHostOptions } from './stream-hosts.ts';

/**
 * Shortest fragment, in seconds; fragments start at video sync samples, so most last a little
 * longer. Like the segments of the providers' HLS streams (4 to 6 s): short enough to start and
 * seek quickly, long enough that a two-hour movie's playlist lists about 1,200 of them and each
 * range request carries a few megabytes.
 */
export const PROGRESSIVE_MP4_FRAGMENT_SECONDS = 6;

/**
 * How long reading an index may take: 40 s reads 10 MiB (a three-hour movie's) at 2 Mbit/s. A
 * lookup's own deadline still applies (`TIER_TWO_PROVIDER_TIMEOUT_MS`).
 */
export const PROGRESSIVE_MP4_INDEX_TIMEOUT_MS = 40_000;

/**
 * Largest index read: the bytes up to the end of `moov`. A three-hour movie's is about 10 MiB
 * (a 54-minute episode's was 2.9 MiB); past it, the file isn't worth reading for its index.
 */
export const PROGRESSIVE_MP4_MAX_INDEX_BYTES = 32 * 1024 * 1024;

/** Sample entries of H.264 and HEVC video, and AAC audio (`mp4a`, checked to be AAC by its `esds`). */
const VIDEO_SAMPLE_ENTRIES: ReadonlySet<string> = new Set(['avc1', 'avc3', ...HEVC_SAMPLE_ENTRIES]);
const AUDIO_SAMPLE_ENTRY = 'mp4a';
/** Track numbers in the generated segments. */
const VIDEO_TRACK_ID = 1;
const AUDIO_TRACK_ID = 2;

/** The samples of one track in a fragment: the first, and the one after the last. */
export interface SampleRange {
	readonly first: number;
	readonly end: number;
}

/** One fragment of the file: a media segment of the playlist. */
export interface ProgressiveMp4Fragment {
	/** When it starts, in seconds: the decode time of its first video sample. */
	readonly start: number;
	/** In seconds, up to the next fragment's start (the end of the video for the last). */
	readonly duration: number;
	/** The smallest range of the file holding all its samples, of both tracks. */
	readonly byteRange: { readonly offset: number; readonly length: number };
	readonly videoSamples: SampleRange;
	/** Audio samples whose decode time falls between its start and the next fragment's. */
	readonly audioSamples: SampleRange;
}

/** A progressive MP4, read from its index. */
export interface ProgressiveMp4 {
	/** The file, as `URL` normalizes it. */
	readonly url: string;
	/** In seconds, as `mvhd` says. */
	readonly duration: number;
	readonly video: VideoFormat;
	readonly audio: AudioFormat | undefined;
	/** Bytes from the start of the file to the end of `moov`. */
	readonly indexLength: number;
	/** In order, never empty. */
	readonly fragments: readonly ProgressiveMp4Fragment[];
	/** `mvhd`'s timescale, and the tracks kept, which the init and media segments are made from. */
	readonly timescale: number;
	readonly videoTrack: Mp4Track;
	readonly audioTrack: Mp4Track | undefined;
}

/** Where `moov` is, or how many bytes from the start of the file are needed to find it. */
type MovieLocation =
	| { readonly found: true; readonly end: number; readonly offset: number }
	| { readonly found: false; readonly needed: number };

/**
 * Finds `moov` among the top-level boxes at the start of a file, from their headers alone.
 *
 * Fails with `invalidResponse` when `mdat` comes first (not a fast start file: the index is at
 * the end) or a box has an invalid size.
 */
function locateMovie(bytes: Uint8Array): Result<MovieLocation> {
	let offset = 0;
	for (;;) {
		const header = readBoxHeader(bytes, offset);
		if (header === undefined) return success({ found: false, needed: offset + 16 });
		if (header.type === 'mdat') {
			return failure('invalidResponse', 'MP4: mdat comes before moov (not a fast start file)');
		}
		if (header.size === 0 || header.size < header.headerLength) {
			return failure('invalidResponse', `MP4: ${header.type} box has an invalid size`);
		}
		const end = offset + header.size;
		if (header.type === 'moov') {
			return success(
				end > bytes.length ? { found: false, needed: end } : { found: true, offset, end }
			);
		}
		offset = end;
	}
}

/**
 * Reads a progressive MP4 from its first bytes, which hold at least `ftyp` and the whole `moov`
 * and may go on into `mdat`. `url` is the file's, which the playlist names.
 *
 * Fails with `invalidResponse` when `url` isn't `https:`, the file isn't fast start, `moov` is
 * cut short or malformed, it has no H.264 or HEVC video track, a codec can't be described (an `mp4a`
 * track whose `esds` doesn't parse, see `parseInitSegment`), or a fragment would hold no bytes.
 */
export function parseProgressiveMp4(bytes: Uint8Array, url: string): Result<ProgressiveMp4> {
	const fileUrl = toHttpsUrl(url);
	if (fileUrl === undefined) return failure('invalidResponse', 'MP4: URL is not https:');
	const location = locateMovie(bytes);
	if (!location.ok) return location;
	if (!location.value.found) {
		return failure('invalidResponse', 'MP4: the file ends before moov does');
	}
	const { offset, end } = location.value;
	const movie = readBoxes(bytes.subarray(offset, end));
	if (!movie.ok) return movie;
	const [movieBox] = movie.value;
	if (movieBox === undefined) return failure('invalidResponse', 'MP4: no moov box');
	const movieBoxes = readBoxes(movieBox.content);
	if (!movieBoxes.ok) return movieBoxes;
	const movieHeaderContent = requireBox(movieBoxes.value, 'mvhd');
	if (!movieHeaderContent.ok) return movieHeaderContent;
	const movieHeader = readMovieHeader(movieHeaderContent.value);
	if (!movieHeader.ok) return movieHeader;
	const { timescale } = movieHeader.value;

	const tracks = selectTracks(movieBoxes.value.filter((box) => box.type === 'trak'));
	if (!tracks.ok) return tracks;
	const videoTrack = readTrack(tracks.value.video, timescale);
	if (!videoTrack.ok) return videoTrack;
	const audioContent = tracks.value.audio;
	const audioTrack = audioContent === undefined ? undefined : readTrack(audioContent, timescale);
	if (audioTrack?.ok === false) return audioTrack;
	const audio = audioTrack?.value;

	const formats = parseInitSegment(
		writeInitSegment(timescale, fragmentedTracks(videoTrack.value, audio))
	);
	if (!formats.ok) return formats;
	if (formats.value.video === undefined) return failure('invalidResponse', 'MP4: no video track');
	const fragments = planFragments(videoTrack.value.samples, videoTrack.value.timescale, audio);
	if (!fragments.ok) return fragments;
	return success({
		url: fileUrl,
		duration: movieHeader.value.duration / timescale,
		video: formats.value.video,
		audio: formats.value.audio,
		indexLength: end,
		fragments: fragments.value,
		timescale,
		videoTrack: videoTrack.value,
		audioTrack: audio
	});
}

/**
 * The contents of the first `trak` of H.264 or HEVC video and of the first of AAC audio (`mp4a`), the
 * others skipped unread.
 */
function selectTracks(
	tracks: readonly { readonly content: Uint8Array }[]
): Result<{ video: Uint8Array; audio: Uint8Array | undefined }> {
	let video: Uint8Array | undefined;
	let audio: Uint8Array | undefined;
	for (const { content } of tracks) {
		const kind = readTrackKind(content);
		if (!kind.ok) return kind;
		const { handler, sampleEntry } = kind.value;
		if (handler === 'vide' && video === undefined && VIDEO_SAMPLE_ENTRIES.has(sampleEntry.type)) {
			video = content;
		} else if (
			handler === 'soun' &&
			audio === undefined &&
			sampleEntry.type === AUDIO_SAMPLE_ENTRY
		) {
			audio = content;
		}
	}
	if (video === undefined) return failure('invalidResponse', 'MP4: no H.264 or HEVC video track');
	return success({ video, audio });
}

/** The tracks of the generated segments: video first. */
function fragmentedTracks(video: Mp4Track, audio: Mp4Track | undefined): FragmentedTrack[] {
	const tracks = [{ id: VIDEO_TRACK_ID, track: video }];
	if (audio !== undefined) tracks.push({ id: AUDIO_TRACK_ID, track: audio });
	return tracks;
}

/**
 * Splits the file into fragments: each starts at a video sync sample (the first at the first
 * sample) and lasts at least `PROGRESSIVE_MP4_FRAGMENT_SECONDS`, except the last; audio samples
 * go to the fragment whose time window holds their decode time.
 */
function planFragments(
	video: SampleTable,
	videoTimescale: number,
	audio: Mp4Track | undefined
): Result<ProgressiveMp4Fragment[]> {
	if (video.count === 0) return failure('invalidResponse', 'MP4: the video track has no samples');
	const fragments: ProgressiveMp4Fragment[] = [];
	const shortest = PROGRESSIVE_MP4_FRAGMENT_SECONDS * videoTimescale;
	const lastVideo = video.count - 1;
	const videoEnd = (video.decodeTimes[lastVideo] ?? 0) + (video.durations[lastVideo] ?? 0);
	let first = 0;
	let audioFirst = 0;
	while (first < video.count) {
		const startTime = video.decodeTimes[first] ?? 0;
		let end = first + 1;
		while (
			end < video.count &&
			!(isSync(video, end) && (video.decodeTimes[end] ?? 0) - startTime >= shortest)
		) {
			end++;
		}
		const last = end === video.count;
		const endTime = last ? videoEnd : (video.decodeTimes[end] ?? 0);
		let audioEnd = 0;
		if (audio !== undefined) {
			audioEnd = last
				? audio.samples.count
				: audioSamplesBefore(audio, endTime, videoTimescale, audioFirst);
		}
		const videoSamples = { first, end };
		const audioSamples = { first: audioFirst, end: audioEnd };
		const byteRange = coveringRange([
			{ samples: video, range: videoSamples },
			{ samples: audio?.samples, range: audioSamples }
		]);
		if (byteRange === undefined)
			return failure('invalidResponse', 'MP4: a fragment holds no bytes');
		fragments.push({
			start: startTime / videoTimescale,
			duration: (endTime - startTime) / videoTimescale,
			byteRange,
			videoSamples,
			audioSamples
		});
		first = end;
		audioFirst = audioEnd;
	}
	return success(fragments);
}

function isSync(samples: SampleTable, sample: number): boolean {
	return samples.sync === undefined || samples.sync[sample] === 1;
}

/**
 * The first audio sample from `from` on whose decode time isn't before `videoTime` (in the video
 * timescale). Compared exactly: `a / audioScale < v / videoScale` holds for a whole `a` exactly
 * when `a < ceil(v × audioScale / videoScale)`, computed in big integers.
 */
function audioSamplesBefore(
	audio: Mp4Track,
	videoTime: number,
	videoTimescale: number,
	from: number
): number {
	const scaledVideoTime = BigInt(videoTime) * BigInt(audio.timescale);
	const scale = BigInt(videoTimescale);
	const limit = Number((scaledVideoTime + scale - 1n) / scale);
	let sample = from;
	while (sample < audio.samples.count && (audio.samples.decodeTimes[sample] ?? 0) < limit) {
		sample++;
	}
	return sample;
}

/** The smallest range of the file holding every non-empty sample of `tracks`, if any. */
function coveringRange(
	tracks: readonly { samples: SampleTable | undefined; range: SampleRange }[]
): { offset: number; length: number } | undefined {
	let start = Infinity;
	let end = 0;
	for (const { samples, range } of tracks) {
		if (samples === undefined) continue;
		for (let sample = range.first; sample < range.end; sample++) {
			const size = samples.sizes[sample] ?? 0;
			if (size === 0) continue;
			const offset = samples.offsets[sample] ?? 0;
			start = Math.min(start, offset);
			end = Math.max(end, offset + size);
		}
	}
	return end === 0 ? undefined : { offset: start, length: end - start };
}

/**
 * Reads a progressive MP4's index from its stream host (with its set's headers, a timeout of
 * `PROGRESSIVE_MP4_INDEX_TIMEOUT_MS` and no `Range`, see `readUpTo`): its boxes up to the end of `moov`, then
 * cancels the rest of the body (see `parseProgressiveMp4`).
 *
 * Fails with `notFound` or `upstream` on an error status, `timeout`, `aborted` or `network` when
 * the request fails, and `invalidResponse` when the index is larger than
 * `PROGRESSIVE_MP4_MAX_INDEX_BYTES`, the file ends before it does, or it can't be read.
 */
export function readProgressiveMp4(
	url: string,
	options: StreamHostOptions
): Promise<Result<ProgressiveMp4>> {
	return readStreamHostFile(url, options, PROGRESSIVE_MP4_INDEX_TIMEOUT_MS, async (response) => {
		const index = await readIndex(response, url);
		return index.ok ? parseProgressiveMp4(index.value, url) : index;
	});
}

/**
 * Reads a body up to the end of its `moov`, finding it from the box headers as they arrive, then
 * cancels the rest.
 *
 * @throws The stream's error when reading fails.
 */
async function readIndex(response: Response, url: string): Promise<Result<Uint8Array>> {
	const reader = response.body?.getReader();
	if (reader === undefined) return failure('invalidResponse', `${describeUrl(url)}: no body`);
	let read: ReadBytes = { buffer: new Uint8Array(0), filled: 0 };
	try {
		for (;;) {
			const location = locateMovie(read.buffer.subarray(0, read.filled));
			if (!location.ok) return location;
			if (location.value.found) return success(read.buffer.subarray(0, location.value.end));
			const { needed } = location.value;
			if (needed > PROGRESSIVE_MP4_MAX_INDEX_BYTES) {
				const limit = String(PROGRESSIVE_MP4_MAX_INDEX_BYTES);
				return failure(
					'invalidResponse',
					`${describeUrl(url)}: MP4 index is larger than ${limit} bytes`
				);
			}
			while (read.filled < needed) {
				const chunk = await reader.read();
				if (chunk.done) {
					return failure('invalidResponse', `${describeUrl(url)}: the file ends before moov does`);
				}
				read = append(read, chunk.value);
			}
		}
	} finally {
		await reader.cancel().catch(() => undefined);
		reader.releaseLock();
	}
}

/** Bytes read so far: the first `filled` of `buffer`. */
interface ReadBytes {
	readonly buffer: Uint8Array;
	readonly filled: number;
}

/**
 * Adds a chunk to the bytes read, growing the buffer as needed. Bytes past
 * `PROGRESSIVE_MP4_MAX_INDEX_BYTES` are dropped: an index never needs them.
 */
function append({ buffer, filled }: ReadBytes, chunk: Uint8Array): ReadBytes {
	const length = Math.min(PROGRESSIVE_MP4_MAX_INDEX_BYTES, filled + chunk.length);
	let target = buffer;
	if (length > buffer.length) {
		target = new Uint8Array(
			Math.min(PROGRESSIVE_MP4_MAX_INDEX_BYTES, Math.max(length, buffer.length * 2))
		);
		target.set(buffer.subarray(0, filled));
	}
	target.set(chunk.subarray(0, length - filled), filled);
	return { buffer: target, filled: length };
}

/**
 * The HLS media playlist of a progressive MP4 (RFC 8216): its init segment and each fragment, as
 * byte ranges of the file. A player fetches them like any fMP4 stream's, then hands the bytes to
 * `progressiveMp4InitSegment` and `progressiveMp4Fragment` to rewrite them.
 */
export function progressiveMp4Playlist(mp4: ProgressiveMp4): string {
	const longest = Math.max(...mp4.fragments.map((fragment) => fragment.duration));
	const lines = [
		'#EXTM3U',
		'#EXT-X-VERSION:7',
		`#EXT-X-TARGETDURATION:${String(Math.ceil(longest))}`,
		'#EXT-X-PLAYLIST-TYPE:VOD',
		'#EXT-X-MEDIA-SEQUENCE:0',
		`#EXT-X-MAP:URI="${mp4.url}",BYTERANGE="${String(mp4.indexLength)}@0"`
	];
	for (const { duration, byteRange } of mp4.fragments) {
		lines.push(
			`#EXTINF:${String(duration)},`,
			`#EXT-X-BYTERANGE:${String(byteRange.length)}@${String(byteRange.offset)}`,
			mp4.url
		);
	}
	lines.push('#EXT-X-ENDLIST', '');
	return lines.join('\n');
}

/**
 * The fMP4 init segment of a progressive MP4: `ftyp`, then a `moov` with the video track (1)
 * and the audio track (2), their sample entries copied from the file, and no samples. It stands
 * for the bytes the playlist's `#EXT-X-MAP` names.
 */
export function progressiveMp4InitSegment(mp4: ProgressiveMp4): Uint8Array<ArrayBuffer> {
	return writeInitSegment(mp4.timescale, fragmentedTracks(mp4.videoTrack, mp4.audioTrack));
}

/**
 * Rewrites a fragment's bytes, its `byteRange` of the file, as an fMP4 media segment: a `moof`
 * (a `traf` per track that has samples in it) and one `mdat` holding its video samples, then
 * its audio samples. `offset` is the fragment's `byteRange.offset`; `sequenceNumber` defaults to
 * its place in the playlist, from 1.
 *
 * Each track's edit is applied as players that read edit lists show the file: video
 * presentation times move by its empty edits' delay minus its media time (B-frames' delay), so
 * the first frame shows at 0, through signed composition offsets; audio decode times move by
 * its delay alone. Audio's media time is left out: a segment's decode times can't be negative,
 * and dropping the samples before it would starve the decoder, which needs them. It is AAC's
 * encoder delay, 1024 samples (21 to 23 ms at 48 and 44.1 kHz), which the audio then plays
 * late by: far below what viewers notice of audio lagging the picture.
 *
 * Fails with `invalidResponse` when `offset` starts no fragment or `bytes` is shorter than its
 * range.
 */
export function progressiveMp4Fragment(
	mp4: ProgressiveMp4,
	offset: number,
	bytes: Uint8Array,
	sequenceNumber?: number
): Result<Uint8Array<ArrayBuffer>> {
	const index = mp4.fragments.findIndex((fragment) => fragment.byteRange.offset === offset);
	const fragment = mp4.fragments[index];
	if (fragment === undefined) {
		return failure('invalidResponse', `MP4: no fragment starts at byte ${String(offset)}`);
	}
	if (bytes.length < fragment.byteRange.length) {
		return failure('invalidResponse', 'MP4: the fragment is cut short');
	}
	const { videoTrack, audioTrack } = mp4;
	const runs: FragmentRun[] = [
		{
			id: VIDEO_TRACK_ID,
			samples: videoTrack.samples,
			...fragment.videoSamples,
			decodeTimeShift: 0,
			compositionShift: videoTrack.edit.delay - videoTrack.edit.mediaTime
		}
	];
	if (audioTrack !== undefined) {
		runs.push({
			id: AUDIO_TRACK_ID,
			samples: audioTrack.samples,
			...fragment.audioSamples,
			decodeTimeShift: audioTrack.edit.delay,
			compositionShift: 0
		});
	}
	return writeMediaSegment(
		sequenceNumber ?? index + 1,
		runs.filter((run) => run.end > run.first),
		bytes,
		offset
	);
}
