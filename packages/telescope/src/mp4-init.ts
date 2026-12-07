/**
 * fMP4 init segments (ISO/IEC 14496-12 and 14496-15): the sample entries of each track, read for
 * their codec configuration (`avcC` for H.264 video, `esds` for AAC audio).
 *
 * @module
 */
import { parseElementaryStreamDescriptor } from './aac.ts';
import { parseSequenceParameterSet } from './h264.ts';
import type { AudioFormat, MediaFormat, VideoFormat } from './media-format.ts';
import { failure, success, type Result } from './result.ts';

/** Boxes on the way from a track (`trak`) to its sample descriptions. */
const SAMPLE_DESCRIPTIONS_PATH = ['mdia', 'minf', 'stbl', 'stsd'] as const;
/** Handler types of video and audio tracks; other tracks (subtitles, metadata) are skipped. */
const VIDEO_HANDLER = 'vide';
const AUDIO_HANDLER = 'soun';
/** Sample entries of H.264 video. */
const H264_SAMPLE_ENTRIES = new Set(['avc1', 'avc3']);
/** Sample entry of MPEG-4 audio. */
const AUDIO_SAMPLE_ENTRY = 'mp4a';
/** Bytes between a sample entry's header and its child boxes (ISO/IEC 14496-12, 12.1.3 and 12.2.3). */
const VISUAL_SAMPLE_ENTRY_FIELDS = 78;
const AUDIO_SAMPLE_ENTRY_FIELDS = 28;
/** Bytes QuickTime sound sample descriptions add after the 28, by their version. */
const AUDIO_SAMPLE_ENTRY_EXTENSIONS: readonly number[] = [0, 16, 36];

/** One box: its type and content. */
interface Box {
	readonly type: string;
	readonly content: Uint8Array;
}

/**
 * Reads the tracks of an fMP4 init segment: the first H.264 video track and the first AAC audio
 * track.
 *
 * Fails with `invalidResponse` when a box is malformed or cut short, no track is found, or a
 * track uses a codec this library can't describe (HEVC, AV1, AC-3, encrypted…).
 */
export function parseInitSegment(bytes: Uint8Array): Result<MediaFormat> {
	const boxes = readBoxes(bytes);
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
function readTrack(track: Uint8Array): Result<{ readonly handler: string; readonly entry: Box }> {
	let handler: string | undefined;
	let content = track;
	for (const type of SAMPLE_DESCRIPTIONS_PATH) {
		const boxes = readBoxes(content);
		if (!boxes.ok) return boxes;
		const box = boxes.value.find((candidate) => candidate.type === type);
		if (box === undefined) return failure('invalidResponse', `MP4: track has no ${type} box`);
		// hdlr: version and flags, pre_defined, then the handler type (4 bytes each).
		const handlerBox = boxes.value.find((candidate) => candidate.type === 'hdlr');
		if (handlerBox !== undefined) handler = readType(handlerBox.content, 8);
		content = box.content;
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

/** The video of an `avc1` or `avc3` sample entry, from the first parameter set of its `avcC`. */
function readVideoEntry(entry: Box): Result<VideoFormat> {
	if (!H264_SAMPLE_ENTRIES.has(entry.type)) {
		return failure('invalidResponse', `MP4: unknown video sample entry ${entry.type}`);
	}
	const children = readBoxes(entry.content.subarray(VISUAL_SAMPLE_ENTRY_FIELDS));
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

/** The audio of an `mp4a` sample entry, from its `esds` box. */
function readAudioEntry(entry: Box): Result<AudioFormat> {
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
	const children = readBoxes(content.subarray(AUDIO_SAMPLE_ENTRY_FIELDS + extension));
	if (!children.ok) return children;
	const descriptor = children.value.find((box) => box.type === 'esds')?.content;
	if (descriptor === undefined) return failure('invalidResponse', 'MP4: mp4a has no esds box');
	// esds: version and flags (4 bytes), then the descriptors.
	return parseElementaryStreamDescriptor(
		descriptor.subarray(4),
		channels > 0 ? channels : undefined
	);
}

/**
 * Splits `bytes` into the boxes they hold, one after the other.
 *
 * Fails with `invalidResponse` when a box's size is invalid or runs past the end.
 */
function readBoxes(bytes: Uint8Array): Result<readonly Box[]> {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const boxes: Box[] = [];
	let offset = 0;
	while (offset + 8 <= bytes.length) {
		let size = view.getUint32(offset);
		let headerLength = 8;
		if (size === 1) {
			// A 64-bit size follows the type; init segments are far below 4 GiB.
			if (offset + 16 > bytes.length || view.getUint32(offset + 8) !== 0) {
				return failure('invalidResponse', 'MP4: box is cut short or too large');
			}
			size = view.getUint32(offset + 12);
			headerLength = 16;
		} else if (size === 0) {
			size = bytes.length - offset;
		}
		if (size < headerLength || offset + size > bytes.length) {
			return failure('invalidResponse', 'MP4: box is cut short or has an invalid size');
		}
		const type = readType(bytes, offset + 4);
		boxes.push({ type, content: bytes.subarray(offset + headerLength, offset + size) });
		offset += size;
	}
	if (offset !== bytes.length) return failure('invalidResponse', 'MP4: box is cut short');
	return success(boxes);
}

/** The four-character code at `offset`. */
function readType(bytes: Uint8Array, offset: number): string {
	return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}
