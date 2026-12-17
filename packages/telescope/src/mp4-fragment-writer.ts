/**
 * Writes fragmented MP4 (ISO/IEC 14496-12, 8.8): an init segment (`ftyp` and a `moov` with no
 * samples, its tracks' sample entries copied from another file) and media segments (`moof` and
 * one `mdat`) whose samples are copied out of a progressive MP4's bytes, as Chromium's Media
 * Source Extensions and hls.js read them.
 *
 * @module
 */
import {
	dataViewOf,
	encodeType,
	encodeUint16,
	encodeUint32,
	encodeUint64,
	writeBox,
	writeFullBox
} from './mp4-boxes.ts';
import type { Mp4Track, SampleTable } from './mp4-sample-tables.ts';
import { failure, success, type Result } from './result.ts';

/** The identity matrix of `mvhd` and `tkhd` (ISO/IEC 14496-12, 8.2.2). */
const IDENTITY_MATRIX = encodeUint32(0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000);
/** `tkhd` flags: track enabled, in the movie (ISO/IEC 14496-12, 8.3.2). */
const TRACK_ENABLED_IN_MOVIE = 0x000003;
/** `tfhd` flag: data offsets count from the start of the `moof` (ISO/IEC 14496-12, 8.8.7). */
const DEFAULT_BASE_IS_MOOF = 0x020000;
/** `trun` flags: data offset, then each sample's duration, size, flags and composition offset. */
const TRACK_RUN_FLAGS = 0x000001 | 0x000100 | 0x000200 | 0x000400 | 0x000800;
/** Bytes `trun` writes per sample with `TRACK_RUN_FLAGS`. */
const TRACK_RUN_SAMPLE_LENGTH = 16;
/** Sample flags (ISO/IEC 14496-12, 8.8.3.1): a sync sample depends on no other. */
const SYNC_SAMPLE_FLAGS = 0x02000000;
/** Sample flags: a non-sync sample depends on others. */
const NON_SYNC_SAMPLE_FLAGS = 0x01010000;
/** Lengths of the boxes of a `moof` that don't grow with its samples. */
const MOVIE_FRAGMENT_HEADER_LENGTH = 16;
const TRACK_FRAGMENT_FIXED_LENGTH = 8 + 16 + 20 + 20;
/** The largest 32-bit box size, which a media segment's `mdat` is kept under. */
const MAX_BOX_SIZE = 0xffffffff;

/** A track of the segments: its number in them (from 1) and the source track. */
export interface FragmentedTrack {
	readonly id: number;
	readonly track: Mp4Track;
}

/** The handler name each kind of track gets in `hdlr`, for tools that show it. */
const HANDLER_NAMES: Readonly<Record<string, string>> = {
	vide: 'VideoHandler',
	soun: 'SoundHandler'
};

/** An init segment for `tracks`, in a movie of `timescale`. */
export function writeInitSegment(
	timescale: number,
	tracks: readonly FragmentedTrack[]
): Uint8Array<ArrayBuffer> {
	const fileType = writeBox(
		'ftyp',
		encodeType('iso6'),
		encodeUint32(0),
		encodeType('iso6isommp41avc1')
	);
	const nextTrackId = Math.max(...tracks.map((entry) => entry.id)) + 1;
	const movieHeader = writeFullBox(
		'mvhd',
		0,
		0,
		// Creation and modification times, timescale, then duration: unknown in a fragmented movie.
		encodeUint32(0, 0, timescale, 0),
		// Rate 1.0, volume 1.0, then 10 reserved bytes.
		encodeUint32(0x00010000),
		encodeUint16(0x0100, 0, 0, 0, 0, 0),
		IDENTITY_MATRIX,
		new Uint8Array(24),
		encodeUint32(nextTrackId)
	);
	const movieExtends = writeBox(
		'mvex',
		...tracks.map(({ id }) =>
			// Track, sample description 1, and no default duration, size or flags: trun has them.
			writeFullBox('trex', 0, 0, encodeUint32(id, 1, 0, 0, 0))
		)
	);
	return concatenate([
		fileType,
		writeBox('moov', movieHeader, ...tracks.map(writeTrack), movieExtends)
	]);
}

/** The `trak` of a track, with no samples. */
function writeTrack({ id, track }: FragmentedTrack): Uint8Array<ArrayBuffer> {
	const audio = track.handler === 'soun';
	const trackHeader = writeFullBox(
		'tkhd',
		0,
		TRACK_ENABLED_IN_MOVIE,
		// Creation and modification times, track, reserved, duration, then 8 reserved bytes.
		encodeUint32(0, 0, id, 0, 0, 0, 0),
		// Layer, alternate group, volume (1.0 for audio), reserved.
		encodeUint16(0, 0, audio ? 0x0100 : 0, 0),
		IDENTITY_MATRIX,
		encodeUint32(track.width, track.height)
	);
	const mediaHeader = writeFullBox(
		'mdhd',
		0,
		0,
		encodeUint32(0, 0, track.timescale, 0),
		encodeUint16(track.language, 0)
	);
	const handler = writeFullBox(
		'hdlr',
		0,
		0,
		encodeUint32(0),
		encodeType(track.handler),
		new Uint8Array(12),
		encodeType(`${HANDLER_NAMES[track.handler] ?? 'Handler'}\0`)
	);
	const mediaInformationHeader = audio
		? writeFullBox('smhd', 0, 0, encodeUint32(0))
		: writeFullBox('vmhd', 0, 1, encodeUint16(0, 0, 0, 0));
	// One data reference: the media is in the same file (flag 1).
	const dataInformation = writeBox(
		'dinf',
		writeFullBox('dref', 0, 0, encodeUint32(1), writeFullBox('url ', 0, 1))
	);
	const sampleTable = writeBox(
		'stbl',
		writeFullBox('stsd', 0, 0, encodeUint32(1), track.sampleEntry),
		writeFullBox('stts', 0, 0, encodeUint32(0)),
		writeFullBox('stsc', 0, 0, encodeUint32(0)),
		writeFullBox('stsz', 0, 0, encodeUint32(0, 0)),
		writeFullBox('stco', 0, 0, encodeUint32(0))
	);
	return writeBox(
		'trak',
		trackHeader,
		writeBox(
			'mdia',
			mediaHeader,
			handler,
			writeBox('minf', mediaInformationHeader, dataInformation, sampleTable)
		)
	);
}

/** The samples of one track in a media segment. */
export interface FragmentRun {
	readonly id: number;
	readonly samples: SampleTable;
	/** The first sample, and the one after the last. */
	readonly first: number;
	readonly end: number;
	/** Added to every decode time. */
	readonly decodeTimeShift: number;
	/** Added to every composition offset. */
	readonly compositionShift: number;
}

/**
 * A media segment: a `moof` with a `traf` per run, then one `mdat` holding the runs' samples in
 * their order, copied out of `source`, which holds the file's bytes from `sourceOffset` on.
 *
 * Fails with `invalidResponse` when a sample isn't within `source`, a composition offset doesn't
 * fit in 32 bits, or the samples don't fit in one `mdat`.
 */
export function writeMediaSegment(
	sequenceNumber: number,
	runs: readonly FragmentRun[],
	source: Uint8Array,
	sourceOffset: number
): Result<Uint8Array<ArrayBuffer>> {
	const movieFragmentLength = runs.reduce(
		(total, run) =>
			total + TRACK_FRAGMENT_FIXED_LENGTH + (run.end - run.first) * TRACK_RUN_SAMPLE_LENGTH,
		8 + MOVIE_FRAGMENT_HEADER_LENGTH
	);
	const mediaLength = runs.reduce((total, run) => total + runLength(run), 0);
	if (8 + mediaLength > MAX_BOX_SIZE) {
		return failure('invalidResponse', 'MP4: fragment is too large for one mdat');
	}
	const media = new Uint8Array(8 + mediaLength);
	dataViewOf(media).setUint32(0, media.length);
	media.set(encodeType('mdat'), 4);
	const trackFragments: Uint8Array[] = [];
	let position = 8;
	for (const run of runs) {
		const copied = copySamples(run, source, sourceOffset, media, position);
		if (!copied.ok) return copied;
		const trackFragment = writeTrackFragment(run, movieFragmentLength + position);
		if (!trackFragment.ok) return trackFragment;
		trackFragments.push(trackFragment.value);
		position += runLength(run);
	}
	const movieFragment = writeBox(
		'moof',
		writeFullBox('mfhd', 0, 0, encodeUint32(sequenceNumber)),
		...trackFragments
	);
	return success(concatenate([movieFragment, media]));
}

/** The bytes of a run's samples. */
function runLength({ samples, first, end }: FragmentRun): number {
	let length = 0;
	for (let sample = first; sample < end; sample++) length += samples.sizes[sample] ?? 0;
	return length;
}

/** Copies a run's samples from `source` into `media` at `position`. */
function copySamples(
	{ samples, first, end }: FragmentRun,
	source: Uint8Array,
	sourceOffset: number,
	media: Uint8Array,
	position: number
): Result<undefined> {
	let target = position;
	for (let sample = first; sample < end; sample++) {
		const start = (samples.offsets[sample] ?? 0) - sourceOffset;
		const size = samples.sizes[sample] ?? 0;
		if (start < 0 || start + size > source.length) {
			return failure('invalidResponse', 'MP4: a sample lies outside the bytes of its fragment');
		}
		media.set(source.subarray(start, start + size), target);
		target += size;
	}
	return success(undefined);
}

/** A run's `traf`, its data starting `dataOffset` bytes after the start of the `moof`. */
function writeTrackFragment(run: FragmentRun, dataOffset: number): Result<Uint8Array<ArrayBuffer>> {
	const { samples, first, end, compositionShift } = run;
	const count = end - first;
	const entries = new Uint8Array(count * TRACK_RUN_SAMPLE_LENGTH);
	const view = dataViewOf(entries);
	for (let index = 0; index < count; index++) {
		const sample = first + index;
		const compositionOffset = (samples.compositionOffsets?.[sample] ?? 0) + compositionShift;
		if (compositionOffset < -(2 ** 31) || compositionOffset >= 2 ** 31) {
			return failure('invalidResponse', 'MP4: composition offset does not fit in 32 bits');
		}
		const sync = samples.sync === undefined || samples.sync[sample] === 1;
		const entry = index * TRACK_RUN_SAMPLE_LENGTH;
		view.setUint32(entry, samples.durations[sample] ?? 0);
		view.setUint32(entry + 4, samples.sizes[sample] ?? 0);
		view.setUint32(entry + 8, sync ? SYNC_SAMPLE_FLAGS : NON_SYNC_SAMPLE_FLAGS);
		view.setInt32(entry + 12, compositionOffset);
	}
	const decodeTime = (samples.decodeTimes[first] ?? 0) + run.decodeTimeShift;
	return success(
		writeBox(
			'traf',
			writeFullBox('tfhd', 0, DEFAULT_BASE_IS_MOOF, encodeUint32(run.id)),
			writeFullBox('tfdt', 1, 0, encodeUint64(decodeTime)),
			// Version 1: signed composition offsets, so a track's edit can move them below zero.
			writeFullBox('trun', 1, TRACK_RUN_FLAGS, encodeUint32(count, dataOffset), entries)
		)
	);
}

/** `parts`, one after the other. */
function concatenate(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
	const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
	let offset = 0;
	for (const part of parts) {
		result.set(part, offset);
		offset += part.length;
	}
	return result;
}
