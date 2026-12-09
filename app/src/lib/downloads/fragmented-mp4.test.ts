/**
 * Tests of the fragmented MP4 muxer: Nebula's real video and audio init segments merged into one
 * (boxes, sizes, track ids and timescales read back by hand-written readers), durations rescaled
 * between movie timescales, and hand-built segments whose fragments are renumbered and moved to
 * another track with their sample tables intact.
 * @module
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	AUDIO_TRACK_ID,
	mergeInitSegments,
	rewriteFragments,
	VIDEO_TRACK_ID
} from './fragmented-mp4.ts';

function fixture(name: string): Uint8Array<ArrayBuffer> {
	return new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
}

const VIDEO_INIT = fixture('nebula-video-init.mp4');
const AUDIO_INIT = fixture('nebula-audio-init.mp4');

function u32(bytes: Uint8Array, offset: number): number {
	return new DataView(bytes.buffer, bytes.byteOffset).getUint32(offset);
}

function setU32(bytes: Uint8Array, offset: number, value: number): void {
	new DataView(bytes.buffer, bytes.byteOffset).setUint32(offset, value);
}

function type(bytes: Uint8Array, offset: number): string {
	return String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
}

/** The (type, size) of each box from `start` to `end`. */
function boxesOf(bytes: Uint8Array, start = 0, end = bytes.byteLength): [string, number, number][] {
	const boxes: [string, number, number][] = [];
	for (let position = start; position < end; position += u32(bytes, position)) {
		boxes.push([type(bytes, position), u32(bytes, position), position]);
	}
	return boxes;
}

/** Where the first box of `name` starts, searching the bytes for its type. */
function boxAt(bytes: Uint8Array, name: string, from = 0): number {
	const text = String.fromCharCode(...bytes);
	return text.indexOf(name, from) - 4;
}

/** A box of `name` around `parts`. */
function box(name: string, ...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
	const size = 8 + parts.reduce((total, part) => total + part.byteLength, 0);
	const bytes = new Uint8Array(size);
	setU32(bytes, 0, size);
	bytes.set(
		Array.from(name, (character) => character.charCodeAt(0)),
		4
	);
	let position = 8;
	for (const part of parts) {
		bytes.set(part, position);
		position += part.byteLength;
	}
	return bytes;
}

/** 32-bit big-endian words. */
function words(...values: number[]): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(values.length * 4);
	values.forEach((value, index) => {
		setU32(bytes, index * 4, value);
	});
	return bytes;
}

describe('mergeInitSegments', () => {
	it("merges Nebula's video and audio init segments into one movie of two tracks", () => {
		const result = mergeInitSegments(VIDEO_INIT, AUDIO_INIT);
		if (!result.ok) expect.unreachable(result.error);
		const merged = result.value;
		// ftyp (28) and moov: its header, mvhd (108), the video trak (561), the audio trak (506), and
		// an mvex of two trex (8 + 32 + 32); the udta boxes of both movies are left out.
		expect(boxesOf(merged).map(([name, size]) => [name, size])).toStrictEqual([
			['ftyp', 28],
			['moov', 8 + 108 + 561 + 506 + 72]
		]);
		expect(merged.subarray(0, 28)).toStrictEqual(VIDEO_INIT.subarray(0, 28));
		const moov = boxesOf(merged, 36, merged.byteLength);
		expect(moov.map(([name, size]) => [name, size])).toStrictEqual([
			['mvhd', 108],
			['trak', 561],
			['trak', 506],
			['mvex', 72]
		]);
		const [mvhd, videoTrak, audioTrak, mvex] = moov.map(([, , start]) => start);
		if (
			mvhd === undefined ||
			videoTrak === undefined ||
			audioTrak === undefined ||
			mvex === undefined
		) {
			expect.unreachable('four boxes');
		}
		// mvhd's next track id, its last field.
		expect(u32(merged, mvhd + 108 - 4)).toBe(3);
		// Each trak's tkhd (version 0) comes first: its track id 20 bytes in.
		expect(type(merged, videoTrak + 8)).toBe('tkhd');
		expect(u32(merged, videoTrak + 8 + 20)).toBe(VIDEO_TRACK_ID);
		expect(u32(merged, audioTrak + 8 + 20)).toBe(AUDIO_TRACK_ID);
		// The media timescales (mdhd, 20 bytes in) are each track's own.
		expect(u32(merged, boxAt(merged, 'mdhd', videoTrak) + 20)).toBe(24000);
		expect(u32(merged, boxAt(merged, 'mdhd', audioTrak) + 20)).toBe(48000);
		// Apart from its track id, the audio trak is the audio init segment's.
		const originalAudio = boxAt(AUDIO_INIT, 'trak');
		const rewritten = merged.slice(audioTrak, audioTrak + 506);
		setU32(rewritten, 8 + 20, 1);
		expect(rewritten).toStrictEqual(AUDIO_INIT.subarray(originalAudio, originalAudio + 506));
		const trex = boxesOf(merged, mvex + 8, mvex + 72);
		expect(trex.map(([name, , start]) => [name, u32(merged, start + 12)])).toStrictEqual([
			['trex', VIDEO_TRACK_ID],
			['trex', AUDIO_TRACK_ID]
		]);
	});

	it("rescales the audio's movie-timescale durations to the video's timescale", () => {
		const audio = AUDIO_INIT.slice();
		// The audio movie counts in 2000ths of a second: its track lasts 4000 (2 s) and its edit 1000
		// (0.5 s). In the video's 1000ths, they are 2000 and 500.
		setU32(audio, boxAt(audio, 'mvhd') + 20, 2000);
		const tkhd = boxAt(audio, 'tkhd');
		setU32(audio, tkhd + 28, 4000);
		const elst = boxAt(audio, 'elst');
		setU32(audio, elst + 16, 1000);
		const result = mergeInitSegments(VIDEO_INIT, audio);
		if (!result.ok) expect.unreachable(result.error);
		const audioTrak = boxAt(result.value, 'trak', boxAt(result.value, 'trak') + 8);
		expect(u32(result.value, boxAt(result.value, 'tkhd', audioTrak) + 28)).toBe(2000);
		expect(u32(result.value, boxAt(result.value, 'elst', audioTrak) + 16)).toBe(500);
		// The media timescale and the edit's media time stay.
		expect(u32(result.value, boxAt(result.value, 'mdhd', audioTrak) + 20)).toBe(48000);
		expect(u32(result.value, boxAt(result.value, 'elst', audioTrak) + 20)).toBe(0);
	});

	it('refuses what is not a one-track fragmented init segment', () => {
		const withoutExtends = VIDEO_INIT.slice();
		// Renaming the mvex leaves the movie without its fragment defaults.
		withoutExtends.set([0x66, 0x72, 0x65, 0x65], boxAt(withoutExtends, 'mvex') + 4);
		expect(mergeInitSegments(withoutExtends, AUDIO_INIT)).toStrictEqual({
			ok: false,
			error: 'unreadableMedia'
		});
		expect(mergeInitSegments(VIDEO_INIT, AUDIO_INIT.subarray(0, 100))).toStrictEqual({
			ok: false,
			error: 'unreadableMedia'
		});
	});
});

/**
 * A fragment of track 1 numbered `sequenceNumber`: a moof (mfhd; traf of tfhd with `flags`,
 * tfdt, and a trun of two samples of 1001 ticks, 3 and 5 bytes, with a data offset to its
 * mdat's data), then that mdat.
 */
function fragment(sequenceNumber: number, flags = 0x020000): Uint8Array<ArrayBuffer>[] {
	const mfhd = box('mfhd', words(0, sequenceNumber));
	const tfhd = box('tfhd', words(flags, 1));
	const tfdt = box('tfdt', words(0, 48048));
	// trun: data offset and sample duration and size present (0x000301), two samples.
	const trunSize = 8 + 4 + 4 + 4 + 2 * 8;
	const moofSize = 8 + mfhd.byteLength + 8 + tfhd.byteLength + tfdt.byteLength + trunSize;
	const trun = box('trun', words(0x000301, 2, moofSize + 8, 1001, 3, 1001, 5));
	const moof = box('moof', mfhd, box('traf', tfhd, tfdt, trun));
	const mdat = box('mdat', Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8));
	return [moof, mdat];
}

function joined(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
	let position = 0;
	for (const part of parts) {
		bytes.set(part, position);
		position += part.byteLength;
	}
	return bytes;
}

describe('rewriteFragments', () => {
	it('keeps the moof and mdat pairs, renumbered and moved to the new track', () => {
		const [moof, mdat] = fragment(7);
		if (moof === undefined || mdat === undefined) expect.unreachable('a pair');
		const segment = joined([
			box('styp', words(0x6d736468)),
			box('sidx', words(0, 1, 2)),
			moof,
			mdat
		]);
		const result = rewriteFragments(segment, AUDIO_TRACK_ID, 5);
		if (!result.ok) expect.unreachable(result.error);
		expect(result.value.fragments).toBe(1);
		const bytes = result.value.bytes;
		expect(boxesOf(bytes).map(([name, size]) => [name, size])).toStrictEqual([
			['moof', moof.byteLength],
			['mdat', 16]
		]);
		// mfhd's sequence number, then tfhd's track id.
		expect(u32(bytes, 8 + 12)).toBe(5);
		expect(u32(bytes, 8 + 16 + 8 + 12)).toBe(AUDIO_TRACK_ID);
		// The rest of the moof is unchanged: tfhd's flags, tfdt, and the sample table, whose data
		// offset still lands on the mdat's first byte.
		const trun = boxAt(bytes, 'trun');
		expect([0, 1, 2, 3, 4, 5, 6].map((index) => u32(bytes, trun + 8 + index * 4))).toStrictEqual([
			0x000301,
			2,
			moof.byteLength + 8,
			1001,
			3,
			1001,
			5
		]);
		expect(bytes[moof.byteLength + 8]).toBe(1);
		expect(u32(bytes, boxAt(bytes, 'tfdt') + 12)).toBe(48048);
		// The input is left as it was.
		expect(u32(segment, boxAt(segment, 'mfhd') + 12)).toBe(7);
	});

	it('numbers every fragment of a segment in order', () => {
		const segment = joined([...fragment(1), ...fragment(2), ...fragment(3)]);
		const result = rewriteFragments(segment, VIDEO_TRACK_ID, 40);
		if (!result.ok) expect.unreachable(result.error);
		expect(result.value.fragments).toBe(3);
		const moofs = boxesOf(result.value.bytes).filter(([name]) => name === 'moof');
		expect(moofs.map(([, , start]) => u32(result.value.bytes, start + 8 + 12))).toStrictEqual([
			40, 41, 42
		]);
		expect(result.value.bytes.byteLength).toBe(segment.byteLength);
	});

	it('refuses fragments it cannot move', () => {
		const [moof, mdat] = fragment(1);
		const [absolute, absoluteData] = fragment(1, 0x000001);
		if (
			moof === undefined ||
			mdat === undefined ||
			absolute === undefined ||
			absoluteData === undefined
		) {
			expect.unreachable('pairs');
		}
		const twoTracks = box(
			'moof',
			box('mfhd', words(0, 1)),
			box('traf', box('tfhd', words(0x020000, 1))),
			box('traf', box('tfhd', words(0x020000, 2)))
		);
		const refused = [
			joined([moof]),
			joined([mdat, moof]),
			joined([moof, box('free'), mdat]),
			joined([absolute, absoluteData]),
			joined([twoTracks, mdat]),
			joined([box('styp', words(0))]),
			moof.subarray(0, 20)
		];
		for (const segment of refused) {
			expect(rewriteFragments(segment, VIDEO_TRACK_ID, 1)).toStrictEqual({
				ok: false,
				error: 'unreadableMedia'
			});
		}
	});
});
