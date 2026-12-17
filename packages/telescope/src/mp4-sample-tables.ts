/**
 * The tracks of a progressive MP4's `moov` (ISO/IEC 14496-12, 8.3 to 8.7): each track's timescale,
 * edit, sample entry, and the sample tables expanded into one row per sample, kept in typed
 * arrays so a three-hour movie's 750,000 samples read in milliseconds and take a few megabytes.
 *
 * @module
 */
import {
	dataViewOf,
	readBoxes,
	readChildren,
	readUint64,
	requireBox,
	type Mp4Box
} from './mp4-boxes.ts';
import { failure, success, type Result } from './result.ts';

/**
 * Most samples a track may have: a three-hour movie has about 260,000 video and 500,000 audio
 * samples, so this allows about six hours of AAC audio at 48 kHz. Each sample takes about 30 bytes
 * of tables once expanded, and a fixed-size `stsz` lets a tiny index claim any count: this keeps
 * a malformed or hostile file to about 30 MiB a track on a cheap TV.
 */
const MAX_SAMPLES = 2 ** 20;
/** `elst`'s media time of an empty edit, which delays the track instead of showing media. */
const EMPTY_EDIT = -1;

/** One row per sample, in decode order. */
export interface SampleTable {
	readonly count: number;
	/** When each sample is decoded, in the track's timescale, the first at 0. */
	readonly decodeTimes: Float64Array;
	readonly durations: Uint32Array;
	/** Each sample's composition time minus its decode time (`ctts`), or `undefined` for none. */
	readonly compositionOffsets: Int32Array | undefined;
	readonly sizes: Uint32Array;
	/** Where each sample starts in the file. */
	readonly offsets: Float64Array;
	/** 1 for a sync sample (`stss`), or `undefined` when every sample is one. */
	readonly sync: Uint8Array | undefined;
}

/** A track's edit list, reduced to what fMP4 segments can carry of it. */
export interface TrackEdit {
	/** How long the empty edits before the media delay the track, in the track's timescale. */
	readonly delay: number;
	/** The media time the track's presentation starts at (its first media edit's), or 0. */
	readonly mediaTime: number;
}

/** One track of the `moov`. */
export interface Mp4Track {
	/** `vide`, `soun`… */
	readonly handler: string;
	readonly timescale: number;
	/** `mdhd`'s language: ISO 639-2/T, three 5-bit letters. */
	readonly language: number;
	/** `tkhd`'s presentation width and height, 16.16 fixed-point numbers. */
	readonly width: number;
	readonly height: number;
	readonly edit: TrackEdit;
	/** The first sample entry of `stsd`, header included, to copy into an init segment. */
	readonly sampleEntry: Uint8Array;
	readonly samples: SampleTable;
}

/** The handler type and first sample entry of a track, read without its sample tables. */
export interface TrackKind {
	readonly handler: string;
	readonly sampleEntry: Mp4Box;
}

/** The `mvhd` of a movie: its timescale and duration in it. */
export interface MovieHeader {
	readonly timescale: number;
	readonly duration: number;
}

/** Reads a `mvhd`'s timescale and duration (ISO/IEC 14496-12, 8.2.2). */
export function readMovieHeader(content: Uint8Array): Result<MovieHeader> {
	const times = readTimes(content, 'mvhd');
	if (!times.ok) return times;
	return success({ timescale: times.value.timescale, duration: times.value.duration });
}

/** A track's handler type and first sample entry, from the content of its `trak`. */
export function readTrackKind(trak: Uint8Array): Result<TrackKind> {
	const boxes = readBoxes(trak);
	if (!boxes.ok) return boxes;
	const media = readChildren(boxes.value, 'mdia');
	if (!media.ok) return media;
	const handler = requireBox(media.value, 'hdlr');
	if (!handler.ok) return handler;
	// hdlr: version and flags, pre_defined, then the handler type (4 bytes each).
	if (handler.value.length < 12) return failure('invalidResponse', 'MP4: hdlr is cut short');
	const handlerType = String.fromCharCode(...handler.value.subarray(8, 12));
	const table = sampleTableBoxes(media.value);
	if (!table.ok) return table;
	const descriptions = requireBox(table.value, 'stsd');
	if (!descriptions.ok) return descriptions;
	// stsd: version and flags, then the entry count (4 bytes each), then the entries.
	const entries = readBoxes(descriptions.value.subarray(8));
	if (!entries.ok) return entries;
	const [sampleEntry] = entries.value;
	if (sampleEntry === undefined) return failure('invalidResponse', 'MP4: stsd holds no entry');
	return success({ handler: handlerType, sampleEntry });
}

/**
 * Reads a whole track from the content of its `trak`, its sample tables expanded.
 * `movieTimescale` is `mvhd`'s, in which edits are timed.
 *
 * Fails with `invalidResponse` when a box is missing, malformed or cut short, the tables
 * disagree on the number of samples, or the track changes its sample entry midway.
 */
export function readTrack(trak: Uint8Array, movieTimescale: number): Result<Mp4Track> {
	const kind = readTrackKind(trak);
	if (!kind.ok) return kind;
	const boxes = readBoxes(trak);
	if (!boxes.ok) return boxes;
	const header = requireBox(boxes.value, 'tkhd');
	if (!header.ok) return header;
	const size = readPresentationSize(header.value);
	if (!size.ok) return size;
	const media = readChildren(boxes.value, 'mdia');
	if (!media.ok) return media;
	const mediaHeader = requireBox(media.value, 'mdhd');
	if (!mediaHeader.ok) return mediaHeader;
	const times = readTimes(mediaHeader.value, 'mdhd');
	if (!times.ok) return times;
	const edit = readEdit(boxes.value, movieTimescale, times.value.timescale);
	if (!edit.ok) return edit;
	const table = sampleTableBoxes(media.value);
	if (!table.ok) return table;
	const samples = readSampleTable(table.value);
	if (!samples.ok) return samples;
	return success({
		handler: kind.value.handler,
		timescale: times.value.timescale,
		language: times.value.language,
		width: size.value.width,
		height: size.value.height,
		edit: edit.value,
		sampleEntry: kind.value.sampleEntry.bytes,
		samples: samples.value
	});
}

/** The boxes of a track's sample table, from those of its `mdia`. */
function sampleTableBoxes(media: readonly Mp4Box[]): Result<readonly Mp4Box[]> {
	const information = readChildren(media, 'minf');
	if (!information.ok) return information;
	return readChildren(information.value, 'stbl');
}

/**
 * The timescale and duration of a `mvhd` or `mdhd` (same layout up to them), and `mdhd`'s
 * language, which follows.
 */
function readTimes(
	content: Uint8Array,
	type: string
): Result<{ timescale: number; duration: number; language: number }> {
	const version = content[0];
	// Version, flags, then creation and modification times of 4 or 8 bytes each.
	const timescaleOffset = version === 1 ? 20 : 12;
	const durationLength = version === 1 ? 8 : 4;
	if (content.length < timescaleOffset + 4 + durationLength + 2) {
		return failure('invalidResponse', `MP4: ${type} is cut short`);
	}
	const view = dataViewOf(content);
	const timescale = view.getUint32(timescaleOffset);
	const durationOffset = timescaleOffset + 4;
	const duration =
		version === 1 ? readUint64(view, durationOffset) : view.getUint32(durationOffset);
	if (timescale === 0 || !Number.isSafeInteger(duration)) {
		return failure('invalidResponse', `MP4: ${type} has an invalid timescale or duration`);
	}
	const language = view.getUint16(durationOffset + durationLength) & 0x7fff;
	return success({ timescale, duration, language });
}

/** `tkhd`'s width and height (ISO/IEC 14496-12, 8.3.2), as 16.16 fixed-point numbers. */
function readPresentationSize(content: Uint8Array): Result<{ width: number; height: number }> {
	// Everything before the width: 76 bytes in version 0, 88 with version 1's 64-bit times.
	const offset = content[0] === 1 ? 88 : 76;
	if (content.length < offset + 8) return failure('invalidResponse', 'MP4: tkhd is cut short');
	const view = dataViewOf(content);
	return success({ width: view.getUint32(offset), height: view.getUint32(offset + 4) });
}

/**
 * A track's edit (ISO/IEC 14496-12, 8.6.6): the empty edits before its first media edit, and
 * that edit's media time. Later edits are ignored: muxers write one media edit, and fMP4 can't
 * express more.
 */
function readEdit(
	trak: readonly Mp4Box[],
	movieTimescale: number,
	trackTimescale: number
): Result<TrackEdit> {
	const edits = trak.find((box) => box.type === 'edts');
	if (edits === undefined) return success({ delay: 0, mediaTime: 0 });
	const editBoxes = readBoxes(edits.content);
	if (!editBoxes.ok) return editBoxes;
	const list = editBoxes.value.find((box) => box.type === 'elst')?.content;
	if (list === undefined) return success({ delay: 0, mediaTime: 0 });
	const view = dataViewOf(list);
	const wide = list[0] === 1;
	const entryLength = wide ? 20 : 12;
	if (list.length < 8) return failure('invalidResponse', 'MP4: elst is cut short');
	const count = view.getUint32(4);
	if (8 + count * entryLength > list.length) {
		return failure('invalidResponse', 'MP4: elst is cut short');
	}
	let emptyDuration = 0;
	for (let index = 0; index < count; index++) {
		const offset = 8 + index * entryLength;
		const segmentDuration = wide ? readUint64(view, offset) : view.getUint32(offset);
		const mediaTime = wide ? Number(view.getBigInt64(offset + 8)) : view.getInt32(offset + 4);
		if (mediaTime !== EMPTY_EDIT) {
			if (mediaTime < 0 || !Number.isSafeInteger(mediaTime)) {
				return failure('invalidResponse', 'MP4: elst has an invalid media time');
			}
			const delay = Math.round((emptyDuration * trackTimescale) / movieTimescale);
			return success({ delay, mediaTime });
		}
		emptyDuration += segmentDuration;
	}
	return success({ delay: 0, mediaTime: 0 });
}

/** Expands the tables of a `stbl` into one row per sample. */
function readSampleTable(table: readonly Mp4Box[]): Result<SampleTable> {
	const sizeBox = requireBox(table, 'stsz');
	if (!sizeBox.ok) return sizeBox;
	const sizes = readSampleSizes(sizeBox.value);
	if (!sizes.ok) return sizes;
	const count = sizes.value.length;
	const timeBox = requireBox(table, 'stts');
	if (!timeBox.ok) return timeBox;
	const times = readDecodeTimes(timeBox.value, count);
	if (!times.ok) return times;
	const compositionBox = table.find((box) => box.type === 'ctts')?.content;
	const compositionOffsets =
		compositionBox === undefined
			? success(undefined)
			: readCompositionOffsets(compositionBox, count);
	if (!compositionOffsets.ok) return compositionOffsets;
	const syncBox = table.find((box) => box.type === 'stss')?.content;
	const sync = syncBox === undefined ? success(undefined) : readSyncSamples(syncBox, count);
	if (!sync.ok) return sync;
	const chunkOffsets = readChunkOffsets(table);
	if (!chunkOffsets.ok) return chunkOffsets;
	const chunkBox = requireBox(table, 'stsc');
	if (!chunkBox.ok) return chunkBox;
	const offsets = readSampleOffsets(chunkBox.value, chunkOffsets.value, sizes.value);
	if (!offsets.ok) return offsets;
	return success({
		count,
		decodeTimes: times.value.decodeTimes,
		durations: times.value.durations,
		compositionOffsets: compositionOffsets.value,
		sizes: sizes.value,
		offsets: offsets.value,
		sync: sync.value
	});
}

/** `stsz` (ISO/IEC 14496-12, 8.7.3.2): one size per sample, or one size for all. */
function readSampleSizes(content: Uint8Array): Result<Uint32Array> {
	if (content.length < 12) return failure('invalidResponse', 'MP4: stsz is cut short');
	const view = dataViewOf(content);
	const fixedSize = view.getUint32(4);
	const count = view.getUint32(8);
	if (count > MAX_SAMPLES) return failure('invalidResponse', 'MP4: track has too many samples');
	if (fixedSize !== 0) return success(new Uint32Array(count).fill(fixedSize));
	if (12 + count * 4 > content.length) return failure('invalidResponse', 'MP4: stsz is cut short');
	const sizes = new Uint32Array(count);
	for (let sample = 0; sample < count; sample++) sizes[sample] = view.getUint32(12 + sample * 4);
	return success(sizes);
}

/** The number of entries of a table box, after checking they fit in it. */
function readEntryCount(
	content: Uint8Array,
	type: string,
	headerLength: number,
	entryLength: number
): Result<number> {
	if (content.length < headerLength) return failure('invalidResponse', `MP4: ${type} is cut short`);
	const count = dataViewOf(content).getUint32(headerLength - 4);
	if (headerLength + count * entryLength > content.length) {
		return failure('invalidResponse', `MP4: ${type} is cut short`);
	}
	return success(count);
}

/** `stts` (ISO/IEC 14496-12, 8.6.1.2): runs of samples of the same duration. */
function readDecodeTimes(
	content: Uint8Array,
	count: number
): Result<{ decodeTimes: Float64Array; durations: Uint32Array }> {
	const entries = readEntryCount(content, 'stts', 8, 8);
	if (!entries.ok) return entries;
	const view = dataViewOf(content);
	const decodeTimes = new Float64Array(count);
	const durations = new Uint32Array(count);
	let sample = 0;
	let time = 0;
	for (let entry = 0; entry < entries.value && sample < count; entry++) {
		const end = Math.min(count, sample + view.getUint32(8 + entry * 8));
		const duration = view.getUint32(12 + entry * 8);
		for (; sample < end; sample++) {
			decodeTimes[sample] = time;
			durations[sample] = duration;
			time += duration;
		}
	}
	if (sample < count) return failure('invalidResponse', 'MP4: stts lists fewer samples than stsz');
	return success({ decodeTimes, durations });
}

/**
 * `ctts` (ISO/IEC 14496-12, 8.6.1.3): runs of samples of the same composition offset. Read as
 * signed in both versions, as FFmpeg does: version 0 is unsigned by the standard, but some
 * muxers write negative offsets in it.
 */
function readCompositionOffsets(content: Uint8Array, count: number): Result<Int32Array> {
	const entries = readEntryCount(content, 'ctts', 8, 8);
	if (!entries.ok) return entries;
	const view = dataViewOf(content);
	const offsets = new Int32Array(count);
	let sample = 0;
	for (let entry = 0; entry < entries.value && sample < count; entry++) {
		const end = Math.min(count, sample + view.getUint32(8 + entry * 8));
		offsets.fill(view.getInt32(12 + entry * 8), sample, end);
		sample = end;
	}
	if (sample < count) return failure('invalidResponse', 'MP4: ctts lists fewer samples than stsz');
	return success(offsets);
}

/** `stss` (ISO/IEC 14496-12, 8.6.2): the numbers, from 1, of the sync samples. */
function readSyncSamples(content: Uint8Array, count: number): Result<Uint8Array> {
	const entries = readEntryCount(content, 'stss', 8, 4);
	if (!entries.ok) return entries;
	const view = dataViewOf(content);
	const sync = new Uint8Array(count);
	for (let entry = 0; entry < entries.value; entry++) {
		const number = view.getUint32(8 + entry * 4);
		if (number === 0 || number > count) {
			return failure('invalidResponse', 'MP4: stss names a sample that does not exist');
		}
		sync[number - 1] = 1;
	}
	return success(sync);
}

/** `stco` or `co64` (ISO/IEC 14496-12, 8.7.5): where each chunk starts in the file. */
function readChunkOffsets(table: readonly Mp4Box[]): Result<Float64Array> {
	const wide = table.find((box) => box.type === 'co64')?.content;
	const content = wide ?? table.find((box) => box.type === 'stco')?.content;
	if (content === undefined) return failure('invalidResponse', 'MP4: no stco or co64 box');
	const entryLength = wide === undefined ? 4 : 8;
	const type = wide === undefined ? 'stco' : 'co64';
	const entries = readEntryCount(content, type, 8, entryLength);
	if (!entries.ok) return entries;
	const view = dataViewOf(content);
	const offsets = new Float64Array(entries.value);
	for (let chunk = 0; chunk < entries.value; chunk++) {
		const offset = 8 + chunk * entryLength;
		offsets[chunk] = wide === undefined ? view.getUint32(offset) : readUint64(view, offset);
	}
	return success(offsets);
}

/**
 * Where each sample starts, from `stsc` (ISO/IEC 14496-12, 8.7.4: runs of chunks holding the
 * same number of samples), the chunks' offsets and the samples' sizes.
 */
function readSampleOffsets(
	content: Uint8Array,
	chunkOffsets: Float64Array,
	sizes: Uint32Array
): Result<Float64Array> {
	const entries = readEntryCount(content, 'stsc', 8, 12);
	if (!entries.ok) return entries;
	const view = dataViewOf(content);
	const count = sizes.length;
	const offsets = new Float64Array(count);
	let sample = 0;
	for (let entry = 0; entry < entries.value && sample < count; entry++) {
		const firstChunk = view.getUint32(8 + entry * 12);
		const samplesPerChunk = view.getUint32(12 + entry * 12);
		const description = view.getUint32(16 + entry * 12);
		const nextFirstChunk =
			entry + 1 < entries.value ? view.getUint32(8 + (entry + 1) * 12) : chunkOffsets.length + 1;
		if (
			(entry === 0 && firstChunk !== 1) ||
			nextFirstChunk <= firstChunk ||
			nextFirstChunk > chunkOffsets.length + 1
		) {
			return failure('invalidResponse', 'MP4: stsc has invalid chunk numbers');
		}
		// A second sample entry would need its own init segment.
		if (description !== 1) {
			return failure('invalidResponse', 'MP4: track changes its sample entry midway');
		}
		for (let chunk = firstChunk; chunk < nextFirstChunk && sample < count; chunk++) {
			let offset = chunkOffsets[chunk - 1] ?? 0;
			const end = Math.min(count, sample + samplesPerChunk);
			for (; sample < end; sample++) {
				offsets[sample] = offset;
				offset += sizes[sample] ?? 0;
			}
		}
	}
	if (sample < count) return failure('invalidResponse', 'MP4: stsc lists fewer samples than stsz');
	if (!offsets.every((offset, index) => Number.isSafeInteger(offset + (sizes[index] ?? 0)))) {
		return failure('invalidResponse', 'MP4: a sample lies beyond 2^53 bytes');
	}
	return success(offsets);
}
