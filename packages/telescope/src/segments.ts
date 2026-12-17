/**
 * Recognising segment formats, and unwrapping Polaris's PNG-wrapped segments.
 * Pure functions over segment bytes.
 *
 * @module
 */
import type { MediaPlaylist } from './playlist.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import { failure, success, type Result } from './result.ts';

/**
 * How many bytes of a stream's media the library reads: an fMP4 init segment whole (Nebula's
 * are 0.8 to 1.8 KiB, Light's about 1 KiB, in December 2026), or the start of an MPEG-TS
 * segment up to its codecs (Polaris's H.264 parameter set comes about 0.5 KiB in, its first
 * ADTS header 2.5 to 3.7 KiB in, PNG wrapping included).
 */
export const MEDIA_HEAD_LENGTH = 8 * 1024;

/** Where a stream's first bytes are read: see `mediaHeadOf`. */
export interface MediaHead {
	readonly url: string;
	/** How many bytes to read from the start of the file. */
	readonly length: number;
	/** False when they aren't the init segment's: they tell the container, not the tracks. */
	readonly holdsTracks: boolean;
}

/** PNG chunk that Polaris hides its MPEG-TS data in. */
const WRAPPED_SEGMENT_CHUNK = 'tsDa';
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** Boxes an fMP4 media or init segment may start with (`ftyp` is optional before `moov`). */
const MP4_FIRST_BOXES = new Set(['ftyp', 'moov', 'styp', 'moof', 'sidx', 'emsg', 'prft']);
const MPEG_TS_SYNC_BYTE = 0x47;
const MPEG_TS_PACKET_LENGTH = 188;

/**
 * How many bytes tell a lost file (`isLostFile`): a RIFF header, its length and `WEBP`.
 */
export const LOST_FILE_HEAD_LENGTH = 12;

/**
 * Whether `head` starts a WebP image: what Polaris's CDN (TikTok's, `ttcdn-us.com`) answers, with
 * a 200, for a file it no longer has (a 72-byte, 1×1 image, December 2026), where other hosts
 * answer 404. A stream whose segments are such images has lost them: it can't play there.
 */
export function isLostFile(head: Uint8Array): boolean {
	return readAscii(head, 0, 4) === 'RIFF' && readAscii(head, 8, 12) === 'WEBP';
}

/** Container of a stream's segments. */
export type Container = 'mpegTs' | 'fragmentedMp4';

/** What the start of a segment says about its format. */
export interface SegmentFormat {
	readonly container: Container;
	readonly wrappedInPng: boolean;
	/** The start of the data, unwrapped from its PNG when it was wrapped. */
	readonly data: Uint8Array;
}

/**
 * Where to read the first `MEDIA_HEAD_LENGTH` bytes of a stream's media: its init segment, or
 * its first segment without one.
 *
 * An init segment that is a byte range of a larger file is read when the range starts the file
 * (`@0`, as single-file streams write it), and no further than the range: the bytes are read
 * from the start without a `Range` (see `StreamHostFetch`), then the rest is cancelled. One
 * further in would need a `Range` from its offset, which the library never sends, and no
 * provider serves one: the file's start is read for its container, and the tracks are left
 * unread.
 */
export function mediaHeadOf(
	playlist: Pick<MediaPlaylist, 'firstSegmentUrl' | 'initSegmentUrl' | 'initSegmentRange'>
): MediaHead {
	const { firstSegmentUrl, initSegmentUrl, initSegmentRange: range } = playlist;
	if (initSegmentUrl === undefined) {
		return { url: firstSegmentUrl, length: MEDIA_HEAD_LENGTH, holdsTracks: true };
	}
	if (range === undefined || range.offset > 0) {
		return { url: initSegmentUrl, length: MEDIA_HEAD_LENGTH, holdsTracks: range === undefined };
	}
	return {
		url: initSegmentUrl,
		length: Math.min(range.length, MEDIA_HEAD_LENGTH),
		holdsTracks: true
	};
}

/**
 * Returns the playable MPEG-TS data inside a PNG-wrapped segment (see
 * `Stream.segmentsWrappedInPng`). Any other segment is returned unchanged, so
 * every segment of every stream can go through it.
 *
 * Polaris segments are valid 1×1 PNG images; the video sits in a made-up
 * `tsDa` chunk, which image decoders skip and video players don't look for.
 * The result is a view on the same buffer, without copying.
 *
 * Fails with `invalidResponse` when the bytes are a PNG without a complete
 * `tsDa` chunk.
 *
 * @example
 * // hls.js: unwrap every fragment before it reaches the demuxer.
 * class UnwrappingLoader extends Hls.DefaultConfig.loader {
 *   load(context, config, callbacks) {
 *     super.load(context, config, {
 *       ...callbacks,
 *       onSuccess: (response, stats, context, details) => {
 *         const unwrapped = unwrapSegment(new Uint8Array(response.data));
 *         if (!unwrapped.ok) return callbacks.onError({ code: 0, text: unwrapped.error.message }, context, details, stats);
 *         response.data = unwrapped.value.slice().buffer;
 *         callbacks.onSuccess(response, stats, context, details);
 *       },
 *     });
 *   }
 * }
 * new Hls({ fLoader: UnwrappingLoader });
 */
export function unwrapSegment(bytes: Uint8Array): Result<Uint8Array> {
	if (!isPng(bytes)) return success(bytes);
	const chunk = findPngChunk(bytes, WRAPPED_SEGMENT_CHUNK);
	if (chunk === undefined)
		return failure('invalidResponse', `PNG segment has no ${WRAPPED_SEGMENT_CHUNK} chunk`);
	if (chunk.start + chunk.length > bytes.length) {
		return failure('invalidResponse', `PNG segment's ${WRAPPED_SEGMENT_CHUNK} chunk is truncated`);
	}
	return success(bytes.subarray(chunk.start, chunk.start + chunk.length));
}

/**
 * Recognises a segment's format from its first bytes (an init segment's, or a media
 * segment's); a few hundred are enough.
 *
 * Fails with "failed" when the host answers with the image it gives for a file it lost (see
 * `isLostFile`), "outdated" when the format is unknown.
 */
export function detectSegmentFormat(head: Uint8Array): ProviderResult<SegmentFormat> {
	if (isLostFile(head)) return providerFailure('failed', LOST_SEGMENTS);
	if (!isPng(head)) return withContainer(head, false);
	const chunk = findPngChunk(head, WRAPPED_SEGMENT_CHUNK);
	if (chunk === undefined) {
		const reason = `segments are PNG images without a ${WRAPPED_SEGMENT_CHUNK} chunk`;
		return providerFailure('outdated', reason);
	}
	return withContainer(head.subarray(chunk.start, chunk.start + chunk.length), true);
}

/** Why a stream whose host lost some of its segments can't play. */
export const LOST_SEGMENTS = 'its host no longer has some of its segments';

/** The format of segments whose (unwrapped) data starts with `data`. */
function withContainer(data: Uint8Array, wrappedInPng: boolean): ProviderResult<SegmentFormat> {
	const container = detectContainer(data);
	if (container === undefined) {
		return providerFailure('outdated', 'segments are in an unknown format');
	}
	return { ok: true, value: { container, wrappedInPng, data } };
}

/** The container `bytes` start, or `undefined` when they are neither MPEG-TS nor fMP4. */
function detectContainer(bytes: Uint8Array): Container | undefined {
	if (
		bytes[0] === MPEG_TS_SYNC_BYTE &&
		(bytes.length <= MPEG_TS_PACKET_LENGTH || bytes[MPEG_TS_PACKET_LENGTH] === MPEG_TS_SYNC_BYTE)
	) {
		return 'mpegTs';
	}
	// An MP4 box's 4-character type sits at bytes 4 to 8.
	if (MP4_FIRST_BOXES.has(readAscii(bytes, 4, 8))) return 'fragmentedMp4';
	return undefined;
}

function isPng(bytes: Uint8Array): boolean {
	return PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

/**
 * Finds a chunk in PNG bytes and returns where its data starts and how long
 * it is. The data may run past the end of `bytes`, so a chunk can be located
 * from just the start of a file.
 */
function findPngChunk(
	bytes: Uint8Array,
	type: string
): { start: number; length: number } | undefined {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	// Each chunk is: 4-byte length, 4-byte type, data, 4-byte CRC.
	for (
		let position = PNG_SIGNATURE.length;
		position + 8 <= bytes.length;
		position += 12 + view.getUint32(position)
	) {
		if (readAscii(bytes, position + 4, position + 8) === type) {
			return { start: position + 8, length: view.getUint32(position) };
		}
	}
	return undefined;
}

function readAscii(bytes: Uint8Array, start: number, end: number): string {
	return String.fromCharCode(...bytes.subarray(start, end));
}
