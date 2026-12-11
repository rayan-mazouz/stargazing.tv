/**
 * The fake stream host's media, from the committed clip in `tests/fixtures/media/` (made by
 * `just test-media`, which needs ffmpeg; the tests don't): an 8-second H.264 and AAC clip, at
 * 160×90 and a few kilobits a second, cut as one MPEG-TS segment and as one fragmented MP4
 * segment with its init segment. A stream is that clip served as every one of its segments,
 * each with its timestamps moved to its place (`media-timestamps.ts`), so the player and the
 * downloads see one continuous stream as long as the playlist says.
 * @module
 */

import { readFileSync } from 'node:fs';
import { shiftFragmentedMp4, shiftMpegTs, trackTimescales } from './media-timestamps.ts';

/** How long a segment (the whole clip) lasts, in seconds. */
export const SEGMENT_DURATION = 8;

/** The committed clip's files. */
const MEDIA_FOLDER = new URL('../fixtures/media/', import.meta.url);

const MPEG_TS_CLIP = readFileSync(new URL('segment.mpegts', MEDIA_FOLDER));
const FRAGMENTED_MP4_INIT = readFileSync(new URL('init.mp4', MEDIA_FOLDER));
const FRAGMENTED_MP4_CLIP = readFileSync(new URL('segment.m4s', MEDIA_FOLDER));
const TIMESCALES = trackTimescales(FRAGMENTED_MP4_INIT);

/** The `index`th MPEG-TS segment of a stream (from 0). */
export function mpegTsSegment(index: number): Buffer {
	return shiftMpegTs(MPEG_TS_CLIP, index * SEGMENT_DURATION);
}

/** The init segment of every fragmented MP4 stream. */
export function fragmentedMp4Init(): Buffer {
	return FRAGMENTED_MP4_INIT;
}

/** The `index`th fragmented MP4 segment of a stream (from 0). */
export function fragmentedMp4Segment(index: number): Buffer {
	return shiftFragmentedMp4(FRAGMENTED_MP4_CLIP, TIMESCALES, index * SEGMENT_DURATION);
}

/** A segment's file name in a playlist: `segment-00042.ts`, with the extension given. */
export function segmentName(index: number, extension: string): string {
	return `segment-${String(index).padStart(5, '0')}.${extension}`;
}

/**
 * A VOD media playlist of a stream lasting `seconds` (a multiple of the segment duration), its
 * segments named with `extension`; fragmented MP4 (`m4s`) names its init segment `init.mp4`.
 */
export function mediaPlaylist(seconds: number, extension: 'ts' | 'm4s' | 'png'): string {
	const count = seconds / SEGMENT_DURATION;
	if (!Number.isInteger(count)) throw new Error(`${String(seconds)} s is not whole segments`);
	const fragmentedMp4 = extension === 'm4s';
	return [
		'#EXTM3U',
		`#EXT-X-VERSION:${fragmentedMp4 ? '7' : '3'}`,
		`#EXT-X-TARGETDURATION:${String(SEGMENT_DURATION)}`,
		'#EXT-X-MEDIA-SEQUENCE:0',
		'#EXT-X-PLAYLIST-TYPE:VOD',
		...(fragmentedMp4 ? ['#EXT-X-MAP:URI="init.mp4"'] : []),
		...Array.from({ length: count }, (_, index) => [
			`#EXTINF:${SEGMENT_DURATION.toFixed(6)},`,
			segmentName(index, extension)
		]).flat(),
		'#EXT-X-ENDLIST',
		''
	].join('\n');
}
