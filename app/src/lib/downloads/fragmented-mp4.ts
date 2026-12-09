/**
 * Our own muxer of fragmented MP4 (AGENTS.md, Downloads): a stream whose audio is a separate
 * rendition (Light's, and Nebula's on a few titles) serves two fragmented MP4 tracks, each with
 * its own init segment and fragments, both numbered as track 1. They become one file:
 *
 * - one init segment: the video's `ftyp`, then a `moov` holding the video's `mvhd` (its next
 *   track id raised), both `trak`s (video as track {@link VIDEO_TRACK_ID}, audio as
 *   {@link AUDIO_TRACK_ID}; the audio's movie-timescale durations rescaled to the video's
 *   timescale) and an `mvex` with both `trex`;
 * - then each segment's `moof`/`mdat` pairs, interleaved by time (`download-order.ts`), each
 *   `moof` renumbered in file order and its `tfhd` moved to its track's new id. A `moof`'s data
 *   offsets count from the `moof` itself (`default-base-is-moof`, which HLS requires), so a pair
 *   moves whole; boxes outside the pairs (`styp`, `sidx`, `prft`, `emsg`) describe the segment
 *   files alone, and are left out.
 *
 * Pure: bytes in, bytes out, every failure a value.
 * @module
 */

import { failure, success, type Result } from '#lib/result.ts';
import {
	buildBox,
	childrenOf,
	concatenate,
	copyBox,
	findBox,
	readBoxes,
	viewOf,
	type Box
} from './mp4-boxes.ts';

/** The video's track id in a muxed file. */
export const VIDEO_TRACK_ID = 1;

/** The audio's track id in a muxed file. */
export const AUDIO_TRACK_ID = 2;

/** Why media couldn't be muxed: its boxes aren't what a fragmented MP4 track holds. */
export type MuxError = 'unreadableMedia';

/** `tfhd` flag: the track fragment gives an absolute data offset, which moving it would break. */
const BASE_DATA_OFFSET_PRESENT = 0x000001;

/** The boxes of one track's init segment the muxer keeps. */
interface TrackInit {
	readonly bytes: Uint8Array;
	readonly ftyp: Box | undefined;
	readonly mvhd: Box;
	readonly trak: Box;
	readonly trex: Box;
	/** `mvex`'s fragment duration, when it gives one. */
	readonly mehd: Box | undefined;
	/** The movie timescale (`mvhd`), in which `tkhd` and `elst` count. */
	readonly movieTimescale: number;
}

/** A full box's version: its first content byte. */
function versionOf(bytes: Uint8Array, box: Box): number | undefined {
	return bytes[box.contentStart];
}

/** The movie timescale of `mvhd`. */
function movieTimescaleOf(bytes: Uint8Array, mvhd: Box): number | undefined {
	const version = versionOf(bytes, mvhd);
	const offset = mvhd.contentStart + (version === 1 ? 20 : 12);
	if (offset + 4 > mvhd.end) return undefined;
	return viewOf(bytes).getUint32(offset);
}

/** Where `tkhd`'s track id is, from its start. */
function tkhdTrackIdOffset(bytes: Uint8Array, tkhd: Box): number {
	return tkhd.contentStart - tkhd.start + (versionOf(bytes, tkhd) === 1 ? 20 : 12);
}

/** Reads the init segment of a one-track fragmented MP4. */
function readTrackInit(bytes: Uint8Array): TrackInit | undefined {
	const top = readBoxes(bytes);
	const moov = top === undefined ? undefined : findBox(top, 'moov');
	if (top === undefined || moov === undefined) return undefined;
	const children = childrenOf(bytes, moov);
	if (children === undefined) return undefined;
	const traks = children.filter((box) => box.type === 'trak');
	const [trak] = traks;
	const mvhd = findBox(children, 'mvhd');
	const mvex = findBox(children, 'mvex');
	if (traks.length !== 1 || trak === undefined || mvhd === undefined || mvex === undefined) {
		return undefined;
	}
	const movieExtends = childrenOf(bytes, mvex);
	const tkhd = findBox(childrenOf(bytes, trak) ?? [], 'tkhd');
	if (movieExtends === undefined || tkhd === undefined) return undefined;
	const trackId = viewOf(bytes).getUint32(tkhd.start + tkhdTrackIdOffset(bytes, tkhd));
	const trex = movieExtends.find(
		(box) =>
			box.type === 'trex' &&
			box.contentStart + 8 <= box.end &&
			viewOf(bytes).getUint32(box.contentStart + 4) === trackId
	);
	const movieTimescale = movieTimescaleOf(bytes, mvhd);
	if (trex === undefined || movieTimescale === undefined || movieTimescale === 0) return undefined;
	return {
		bytes,
		ftyp: findBox(top, 'ftyp'),
		mvhd,
		trak,
		trex,
		mehd: findBox(movieExtends, 'mehd'),
		movieTimescale
	};
}

/** Rescales `value` from one timescale to another, or `undefined` past `maximum`. */
function rescale(value: bigint, from: number, to: number, maximum: bigint): bigint | undefined {
	if (from === to) return value;
	const scaled = (value * BigInt(to) + BigInt(from) / 2n) / BigInt(from);
	return scaled > maximum ? undefined : scaled;
}

const MAXIMUM_32_BITS = 0xffff_ffffn;
const MAXIMUM_64_BITS = 0xffff_ffff_ffff_ffffn;

/**
 * Rescales a 32- or 64-bit duration of `box` (in `copy`) at `offset` from its start; `false`
 * when it doesn't fit.
 */
function rescaleField(
	copy: Uint8Array,
	box: Box,
	offset: number,
	wide: boolean,
	from: number,
	to: number
): boolean {
	const view = viewOf(copy);
	const position = box.start + offset;
	if (position + (wide ? 8 : 4) > box.end) return false;
	const value = wide ? view.getBigUint64(position) : BigInt(view.getUint32(position));
	// All ones means "unknown": it stays so.
	if (value === (wide ? MAXIMUM_64_BITS : MAXIMUM_32_BITS)) return true;
	const scaled = rescale(value, from, to, wide ? MAXIMUM_64_BITS : MAXIMUM_32_BITS);
	if (scaled === undefined) return false;
	if (wide) view.setBigUint64(position, scaled);
	else view.setUint32(position, Number(scaled));
	return true;
}

/**
 * The `trak` of `init` as track `trackId`, with its movie-timescale durations (`tkhd`'s duration,
 * `elst`'s segment durations) rescaled from its own movie timescale to `movieTimescale`.
 */
function rewriteTrak(
	init: TrackInit,
	trackId: number,
	movieTimescale: number
): Uint8Array<ArrayBuffer> | undefined {
	const copy = copyBox(init.bytes, init.trak);
	const [trak] = readBoxes(copy) ?? [];
	const children = trak === undefined ? undefined : childrenOf(copy, trak);
	const tkhd = children === undefined ? undefined : findBox(children, 'tkhd');
	if (children === undefined || tkhd === undefined) return undefined;
	const wideHeader = versionOf(copy, tkhd) === 1;
	viewOf(copy).setUint32(tkhd.start + tkhdTrackIdOffset(copy, tkhd), trackId);
	const from = init.movieTimescale;
	const durationOffset = tkhd.contentStart - tkhd.start + (wideHeader ? 28 : 20);
	if (!rescaleField(copy, tkhd, durationOffset, wideHeader, from, movieTimescale)) return undefined;
	const edts = findBox(children, 'edts');
	const elst = edts === undefined ? undefined : findBox(childrenOf(copy, edts) ?? [], 'elst');
	if (elst === undefined) return copy;
	const wideEntries = versionOf(copy, elst) === 1;
	const entryBytes = wideEntries ? 20 : 12;
	const countOffset = elst.contentStart + 4;
	if (countOffset + 4 > elst.end) return undefined;
	const count = viewOf(copy).getUint32(countOffset);
	for (let index = 0; index < count; index += 1) {
		const offset = countOffset + 4 + index * entryBytes - elst.start;
		if (!rescaleField(copy, elst, offset, wideEntries, from, movieTimescale)) return undefined;
	}
	return copy;
}

/** A copy of `trex` (in `bytes`) for track `trackId`. */
function rewriteTrex(bytes: Uint8Array, trex: Box, trackId: number): Uint8Array<ArrayBuffer> {
	const copy = copyBox(bytes, trex);
	viewOf(copy).setUint32(trex.contentStart - trex.start + 4, trackId);
	return copy;
}

/**
 * The init segment of the muxed file, from the init segments of the video and of its separate
 * audio (each a one-track fragmented MP4).
 */
export function mergeInitSegments(
	video: Uint8Array,
	audio: Uint8Array
): Result<Uint8Array<ArrayBuffer>, MuxError> {
	const videoInit = readTrackInit(video);
	const audioInit = readTrackInit(audio);
	if (videoInit === undefined || audioInit === undefined) return failure('unreadableMedia');
	const movieTimescale = videoInit.movieTimescale;
	const videoTrak = rewriteTrak(videoInit, VIDEO_TRACK_ID, movieTimescale);
	const audioTrak = rewriteTrak(audioInit, AUDIO_TRACK_ID, movieTimescale);
	if (videoTrak === undefined || audioTrak === undefined) return failure('unreadableMedia');
	const mvhd = copyBox(video, videoInit.mvhd);
	// The next track id is `mvhd`'s last field, whatever its version.
	viewOf(mvhd).setUint32(mvhd.byteLength - 4, AUDIO_TRACK_ID + 1);
	const mvex = buildBox('mvex', [
		...(videoInit.mehd === undefined ? [] : [copyBox(video, videoInit.mehd)]),
		rewriteTrex(video, videoInit.trex, VIDEO_TRACK_ID),
		rewriteTrex(audio, audioInit.trex, AUDIO_TRACK_ID)
	]);
	const moov = buildBox('moov', [mvhd, videoTrak, audioTrak, mvex]);
	const ftyp = videoInit.ftyp === undefined ? [] : [copyBox(video, videoInit.ftyp)];
	return success(concatenate([...ftyp, moov]));
}

/** A segment's fragments, rewritten for the muxed file. */
export interface RewrittenFragments {
	readonly bytes: Uint8Array<ArrayBuffer>;
	/** How many fragments (`moof`/`mdat` pairs) it holds. */
	readonly fragments: number;
}

/** A copy of `moof` numbered `sequenceNumber`, its one track fragment moved to `trackId`. */
function rewriteMoof(
	bytes: Uint8Array,
	moof: Box,
	trackId: number,
	sequenceNumber: number
): Uint8Array<ArrayBuffer> | undefined {
	const copy = copyBox(bytes, moof);
	const view = viewOf(copy);
	const [box] = readBoxes(copy) ?? [];
	const children = box === undefined ? undefined : childrenOf(copy, box);
	const mfhd = children === undefined ? undefined : findBox(children, 'mfhd');
	const trafs = children?.filter((child) => child.type === 'traf') ?? [];
	const [traf] = trafs;
	if (mfhd === undefined || traf === undefined || trafs.length !== 1) return undefined;
	const tfhd = findBox(childrenOf(copy, traf) ?? [], 'tfhd');
	if (mfhd.contentStart + 8 > mfhd.end || tfhd === undefined || tfhd.contentStart + 8 > tfhd.end) {
		return undefined;
	}
	if ((view.getUint32(tfhd.contentStart) & BASE_DATA_OFFSET_PRESENT) !== 0) return undefined;
	view.setUint32(mfhd.contentStart + 4, sequenceNumber);
	view.setUint32(tfhd.contentStart + 4, trackId);
	return copy;
}

/**
 * The fragments of one segment of a track, for the muxed file: each `moof` with its `mdat`, the
 * `moof`s numbered from `firstSequenceNumber` and moved to `trackId`. Fails when the segment holds
 * no fragment, a `moof` not followed by its `mdat`, a `moof` of several tracks, or a track
 * fragment with an absolute data offset.
 */
export function rewriteFragments(
	segment: Uint8Array,
	trackId: number,
	firstSequenceNumber: number
): Result<RewrittenFragments, MuxError> {
	const boxes = readBoxes(segment);
	if (boxes === undefined) return failure('unreadableMedia');
	const parts: Uint8Array[] = [];
	let fragments = 0;
	for (const [index, box] of boxes.entries()) {
		if (box.type === 'mdat') {
			if (boxes[index - 1]?.type !== 'moof') return failure('unreadableMedia');
			parts.push(segment.subarray(box.start, box.end));
		} else if (box.type === 'moof') {
			if (boxes[index + 1]?.type !== 'mdat') return failure('unreadableMedia');
			const moof = rewriteMoof(segment, box, trackId, firstSequenceNumber + fragments);
			if (moof === undefined) return failure('unreadableMedia');
			parts.push(moof);
			fragments += 1;
		}
	}
	if (fragments === 0) return failure('unreadableMedia');
	return success({ bytes: concatenate(parts), fragments });
}
