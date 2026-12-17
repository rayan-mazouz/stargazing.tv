/**
 * fMP4 init segments (ISO/IEC 14496-12 and 14496-15, and QuickTime's variant of them): the sample
 * entries of each track, read for their codec configuration (`avcC` for H.264 video, `hvcC` for
 * HEVC, `esds` for AAC audio).
 *
 * @module
 */
import { parseElementaryStreamDescriptor } from './aac.ts';
import { parseSequenceParameterSet } from './h264.ts';
import { HEVC_SAMPLE_ENTRIES, hevcCodec, isHdrColour } from './hevc.ts';
import type { AudioFormat, MediaFormat, VideoFormat } from './media-format.ts';
import { readBoxes, readBoxHeader, readType, type Mp4Box } from './mp4-boxes.ts';
import { failure, success, type Result } from './result.ts';

/** Boxes on the way from a track's media (`mdia`) to its sample descriptions. */
const SAMPLE_DESCRIPTIONS_PATH = ['minf', 'stbl', 'stsd'] as const;
/** Handler types of video and audio tracks; other tracks (subtitles, metadata) are skipped. */
const VIDEO_HANDLER = 'vide';
const AUDIO_HANDLER = 'soun';
/** Sample entries of H.264 video. */
const H264_SAMPLE_ENTRIES = new Set(['avc1', 'avc3']);
/** Sample entry of MPEG-4 audio. */
const AUDIO_SAMPLE_ENTRY = 'mp4a';
/** Where a visual sample entry's content holds its width and height (16 bits each). */
const VISUAL_SAMPLE_ENTRY_WIDTH_OFFSET = 24;
/** Bytes between a sample entry's header and its child boxes (ISO/IEC 14496-12, 12.1.3 and 12.2.3). */
const VISUAL_SAMPLE_ENTRY_FIELDS = 78;
const AUDIO_SAMPLE_ENTRY_FIELDS = 28;
/** Bytes QuickTime sound sample descriptions add after the 28, by their version. */
const AUDIO_SAMPLE_ENTRY_EXTENSIONS: readonly number[] = [0, 16, 36];
/** QuickTime's box of a sound description's decompression parameters, which may hold `esds`. */
const QUICKTIME_DECOMPRESSION_PARAMETERS = 'wave';
/** The zero that may end QuickTime's lists of boxes inside a sample entry. */
const QUICKTIME_TERMINATOR_LENGTH = 4;

/**
 * Reads the tracks of an fMP4 init segment: the first video track (H.264 or HEVC) and the first
 * AAC audio track. The bytes may go on after the init segment's `moov`, and end anywhere there.
 *
 * Fails with `invalidResponse` when a box is malformed or cut short, no track is found, or a
 * track uses a codec this library can't describe (AV1, AC-3, encrypted…).
 */
export function parseInitSegment(bytes: Uint8Array): Result<MediaFormat> {
	const boxes = readTopLevelBoxes(bytes);
	if (!boxes.ok) return boxes;
	const movie = boxes.value.find((box) => box.type === 'moov');
	if (movie === undefined) return failure('invalidResponse', 'MP4: no moov box');
	const movieBoxes = readBoxes(movie.content);
	if (!movieBoxes.ok) return movieBoxes;

	let video: VideoFormat | undefined;
	let audio: AudioFormat | undefined;
	for (const trackBox of movieBoxes.value.filter((box) => box.type === 'trak')) {
		const track = readTrack(trackBox.content);
		if (!track.ok) return track;
		const { handler, entry } = track.value;
		if (handler === VIDEO_HANDLER && video === undefined) {
			const format = readVideoEntry(entry);
			if (!format.ok) return format;
			video = format.value;
		} else if (handler === AUDIO_HANDLER && audio === undefined) {
			const format = readAudioEntry(entry);
			if (!format.ok) return format;
			audio = format.value;
		}
	}
	if (video === undefined && audio === undefined) {
		return failure('invalidResponse', 'MP4: no video or audio track');
	}
	return success({ video, audio });
}

/**
 * A track's handler type (`vide`, `soun`…) and first sample entry, from the content of its
 * `trak` box.
 */
function readTrack(
	track: Uint8Array
): Result<{ readonly handler: string; readonly entry: Mp4Box }> {
	const media = findBox(track, 'mdia');
	if (!media.ok) return media;
	const mediaBoxes = readBoxes(media.value);
	if (!mediaBoxes.ok) return mediaBoxes;
	// The media's own hdlr: QuickTime puts a data handler's hdlr (`url `) inside minf too.
	// hdlr: version and flags, pre_defined, then the handler type (4 bytes each).
	const handlerBox = mediaBoxes.value.find((box) => box.type === 'hdlr');
	const handler = handlerBox === undefined ? undefined : readType(handlerBox.content, 8);
	let content = media.value;
	for (const type of SAMPLE_DESCRIPTIONS_PATH) {
		const box = findBox(content, type);
		if (!box.ok) return box;
		content = box.value;
	}
	// stsd: version and flags, then the entry count (4 bytes each), then the entries.
	const entries = readBoxes(content.subarray(8));
	if (!entries.ok) return entries;
	const [entry] = entries.value;
	if (handler === undefined || entry === undefined) {
		return failure('invalidResponse', 'MP4: track has no handler or sample entry');
	}
	return success({ handler, entry });
}

/** The content of the first `type` box among those `bytes` hold. */
function findBox(bytes: Uint8Array, type: string): Result<Uint8Array> {
	const boxes = readBoxes(bytes);
	if (!boxes.ok) return boxes;
	const box = boxes.value.find((candidate) => candidate.type === type);
	if (box === undefined) return failure('invalidResponse', `MP4: track has no ${type} box`);
	return success(box.content);
}

/** The video of an H.264 (`avc1`, `avc3`) or HEVC (`hvc1`, `hev1`) sample entry. */
function readVideoEntry(entry: Mp4Box): Result<VideoFormat> {
	if (HEVC_SAMPLE_ENTRIES.has(entry.type)) return readHevcEntry(entry);
	if (!H264_SAMPLE_ENTRIES.has(entry.type)) {
		return failure('invalidResponse', `MP4: unknown video sample entry ${entry.type}`);
	}
	const children = readSampleEntryBoxes(entry.content.subarray(VISUAL_SAMPLE_ENTRY_FIELDS));
	if (!children.ok) return children;
	const configuration = children.value.find((box) => box.type === 'avcC')?.content;
	if (configuration === undefined) return failure('invalidResponse', 'MP4: avc1 has no avcC box');
	// AVCDecoderConfigurationRecord: 5 bytes, the parameter set count, then each one's 16-bit length.
	const count = (configuration[5] ?? 0) & 0x1f;
	const length = ((configuration[6] ?? 0) << 8) | (configuration[7] ?? 0);
	if (count === 0 || 8 + length > configuration.length) {
		return failure('invalidResponse', 'MP4: avcC holds no complete sequence parameter set');
	}
	const video = parseSequenceParameterSet(configuration.subarray(8, 8 + length));
	if (!video.ok) return video;
	// The sample entry names the codec: avc3 carries parameter sets in the samples too.
	return success({ ...video.value, codec: video.value.codec.replace('avc1', entry.type) });
}

/**
 * The video of an HEVC sample entry: its codec from `hvcC`, its picture size from the entry's
 * own fields, HDR from its colour box (see `isHdrColour`). The frame rate is left unknown: it is
 * only in the parameter sets, which this library doesn't read for HEVC.
 */
function readHevcEntry(entry: Mp4Box): Result<VideoFormat> {
	const content = entry.content;
	if (content.length < VISUAL_SAMPLE_ENTRY_FIELDS) {
		return failure('invalidResponse', `MP4: ${entry.type} sample entry is cut short`);
	}
	const children = readSampleEntryBoxes(content.subarray(VISUAL_SAMPLE_ENTRY_FIELDS));
	if (!children.ok) return children;
	const configuration = children.value.find((box) => box.type === 'hvcC')?.content;
	if (configuration === undefined) {
		return failure('invalidResponse', `MP4: ${entry.type} has no hvcC box`);
	}
	const codec = hevcCodec(entry.type, configuration);
	if (!codec.ok) return codec;
	const view = new DataView(content.buffer, content.byteOffset, content.byteLength);
	return success({
		codec: codec.value,
		width: view.getUint16(VISUAL_SAMPLE_ENTRY_WIDTH_OFFSET),
		height: view.getUint16(VISUAL_SAMPLE_ENTRY_WIDTH_OFFSET + 2),
		frameRate: undefined,
		hdr: isHdrColour(children.value)
	});
}

/** The audio of an `mp4a` sample entry, from its `esds` box. */
function readAudioEntry(entry: Mp4Box): Result<AudioFormat> {
	if (entry.type !== AUDIO_SAMPLE_ENTRY) {
		return failure('invalidResponse', `MP4: unknown audio sample entry ${entry.type}`);
	}
	const content = entry.content;
	const view = new DataView(content.buffer, content.byteOffset, content.byteLength);
	if (content.length < AUDIO_SAMPLE_ENTRY_FIELDS) {
		return failure('invalidResponse', 'MP4: mp4a sample entry is cut short');
	}
	const extension = AUDIO_SAMPLE_ENTRY_EXTENSIONS[view.getUint16(8)];
	if (extension === undefined) return failure('invalidResponse', 'MP4: unknown mp4a version');
	const channels = view.getUint16(16);
	const children = readSampleEntryBoxes(content.subarray(AUDIO_SAMPLE_ENTRY_FIELDS + extension));
	if (!children.ok) return children;
	// QuickTime's version 1 and 2 descriptions put it inside a `wave` box.
	const wave = children.value.find((box) => box.type === QUICKTIME_DECOMPRESSION_PARAMETERS);
	const waveChildren = wave === undefined ? success([]) : readSampleEntryBoxes(wave.content);
	if (!waveChildren.ok) return waveChildren;
	const descriptor = [...children.value, ...waveChildren.value].find(
		(box) => box.type === 'esds'
	)?.content;
	if (descriptor === undefined) return failure('invalidResponse', 'MP4: mp4a has no esds box');
	// esds: version and flags (4 bytes), then the descriptors.
	return parseElementaryStreamDescriptor(
		descriptor.subarray(4),
		channels > 0 ? channels : undefined
	);
}

/**
 * The boxes of a sample entry after its fields. QuickTime may end them with a 32-bit zero, as
 * FFmpeg's reader allows; it is only looked for when they don't parse without it.
 */
function readSampleEntryBoxes(bytes: Uint8Array): Result<readonly Mp4Box[]> {
	const boxes = readBoxes(bytes);
	const end = bytes.length - QUICKTIME_TERMINATOR_LENGTH;
	if (boxes.ok || end < 0 || bytes.subarray(end).some((byte) => byte !== 0)) return boxes;
	return readBoxes(bytes.subarray(0, end));
}

/**
 * The top-level boxes of an init segment. The bytes read may go on past it, into a media
 * segment of the same file, and end inside one of its boxes: once `moov` is whole, a box that
 * runs past the end ends the list.
 *
 * Fails with `invalidResponse` when a box's size is invalid, or one runs past the end before
 * `moov` is whole.
 */
function readTopLevelBoxes(bytes: Uint8Array): Result<readonly Mp4Box[]> {
	const boxes: Mp4Box[] = [];
	let offset = 0;
	while (offset < bytes.length) {
		const header = readBoxHeader(bytes, offset);
		const size = header?.size === 0 ? bytes.length - offset : header?.size;
		const cut = header === undefined || size === undefined || offset + size > bytes.length;
		if (cut && boxes.some((box) => box.type === 'moov')) return success(boxes);
		if (header === undefined) return failure('invalidResponse', 'MP4: box is cut short');
		if (size === undefined || cut || size < header.headerLength) {
			return failure('invalidResponse', 'MP4: box is cut short or has an invalid size');
		}
		boxes.push({
			type: header.type,
			content: bytes.subarray(offset + header.headerLength, offset + size),
			bytes: bytes.subarray(offset, offset + size)
		});
		offset += size;
	}
	return success(boxes);
}
