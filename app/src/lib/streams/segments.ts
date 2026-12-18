/**
 * The bytes of a stream's files as the demuxer must see them, for the player's loader and the
 * downloads alike: Polaris hides each MPEG-TS segment inside a PNG image, Rigel's segments carry
 * several audio tracks of which the one chosen must come first, and an MP4 file (Capella's on some
 * episodes) is played as HLS: its playlist and init segment are made from its index, without a
 * request, and each fragment's byte range of the file is rebuilt as an fMP4 fragment.
 * @module
 */

import {
	progressiveMp4Fragment,
	progressiveMp4InitSegment,
	progressiveMp4Playlist,
	selectMuxedAudio,
	unwrapSegment,
	type ProgressiveMp4
} from '@stargazing/telescope';

/** An MP4 file's index (`PlayableStream.progressiveFile`), read by the lookup. */
export type ProgressiveFile = ProgressiveMp4;

/** `bytes` as an `ArrayBuffer` of its own, or `data` itself when they are all of it. */
function bufferOf(bytes: Uint8Array, data?: ArrayBuffer): ArrayBuffer {
	if (data !== undefined && bytes.byteOffset === 0 && bytes.byteLength === data.byteLength) {
		return data;
	}
	return bytes.slice().buffer;
}

/**
 * The playable data of a segment of a stream whose segments are wrapped in PNG images
 * (`PlayableStream.segmentsWrappedInPng`), as a buffer of its own; any other segment comes back
 * as it is. `undefined` when a PNG holds no complete video data: the segment is unusable.
 */
export function unwrappedSegment(data: ArrayBuffer): ArrayBuffer | undefined {
	const unwrapped = unwrapSegment(new Uint8Array(data));
	return unwrapped.ok ? bufferOf(unwrapped.value, data) : undefined;
}

/**
 * An MPEG-TS segment that plays its audio track `track` (`MuxedAudio.index`) first, the others
 * kept after it; `undefined` when it has no such track or can't be read.
 */
export function segmentWithAudio(data: ArrayBuffer, track: number): ArrayBuffer | undefined {
	const selected = selectMuxedAudio(new Uint8Array(data), track);
	return selected.ok ? bufferOf(selected.value) : undefined;
}

/** The HLS media playlist of an MP4 file: its fragments, as byte ranges of the file. */
export function progressiveFilePlaylist(file: ProgressiveFile): string {
	return progressiveMp4Playlist(file);
}

/** The fMP4 init segment of an MP4 file, made from its index: its playlist's `#EXT-X-MAP`. */
export function progressiveFileInitSegment(file: ProgressiveFile): ArrayBuffer {
	return bufferOf(progressiveMp4InitSegment(file));
}

/**
 * The fragment of an MP4 file whose byte range starts at `offset`, rebuilt as fMP4 from `data`,
 * the bytes of that range (numbered `sequenceNumber` in its `moof`); `undefined` when no fragment
 * starts there or `data` is short of it.
 */
export function progressiveFileFragment(
	file: ProgressiveFile,
	offset: number,
	data: ArrayBuffer,
	sequenceNumber?: number
): ArrayBuffer | undefined {
	const fragment = progressiveMp4Fragment(file, offset, new Uint8Array(data), sequenceNumber);
	return fragment.ok ? bufferOf(fragment.value) : undefined;
}
