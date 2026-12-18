/**
 * What a stream's media really holds, as read from its first bytes (an fMP4 init segment, or the
 * start of an MPEG-TS segment): the exact codecs a player checks with
 * `MediaSource.isTypeSupported`, the picture size and the frame rate.
 *
 * @module
 */
import { parseInitSegment } from './mp4-init.ts';
import { parseTransportStreamHead } from './mpeg-ts.ts';
import type { Result } from './result.ts';
import type { Container } from './segments.ts';

/**
 * The video track of a stream: as its H.264 sequence parameter set describes it, or for HEVC, as
 * its MP4 sample entry does (see `hevc.ts`).
 */
export interface VideoFormat {
	/** RFC 6381 codec, e.g. "avc1.4d4032" (H.264 Main profile, level 5.0) or "hvc1.1.6.L120.90". */
	readonly codec: string;
	/** Picture width in pixels, after cropping. */
	readonly width: number;
	/** Picture height in pixels, after cropping. */
	readonly height: number;
	/** Frames per second, when the stream declares a fixed rate (at most 240). */
	readonly frameRate: number | undefined;
	/** True for a PQ or HLG transfer function (HDR). */
	readonly hdr: boolean;
}

/** The audio track of a stream. */
export interface AudioFormat {
	/** RFC 6381 codec, e.g. "mp4a.40.2" (AAC-LC). */
	readonly codec: string;
	/** Channel count, when the media says. */
	readonly channels: number | undefined;
}

/** The tracks found at the start of a stream's media: an audio-only rendition has no video. */
export interface MediaFormat {
	readonly video: VideoFormat | undefined;
	readonly audio: AudioFormat | undefined;
}

/**
 * Reads the tracks of a stream from the first bytes of its media, already unwrapped from any
 * PNG: an fMP4 init segment, or the start of an MPEG-TS segment.
 *
 * Fails with `invalidResponse` when the bytes are malformed, cut before the codecs, or hold a
 * codec this library can't describe.
 */
export function readMediaFormat(head: Uint8Array, container: Container): Result<MediaFormat> {
	return container === 'fragmentedMp4' ? parseInitSegment(head) : parseTransportStreamHead(head);
}
