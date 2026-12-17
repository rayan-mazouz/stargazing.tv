/**
 * Tests of segments carrying several audio tracks (Rigel's Squid Game S1E1, recorded in December
 * 2026): reading their languages, and choosing one by rewriting the program map table, whose
 * expected order and CRC FFmpeg confirmed on the whole segment.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { crc32Mpeg2, readMuxedAudio, selectMuxedAudio } from '../src/muxed-audio.ts';
import { readPackets, readProgramStreams } from '../src/mpeg-ts.ts';
import { fixtureBytes } from './helpers.ts';

/** The elementary streams' packet identifiers, in the order the program map table lists them. */
function streamOrder(segment: Uint8Array): readonly number[] {
	const packets = readPackets(segment);
	if (!packets.ok) expect.unreachable(packets.error.message);
	const streams = readProgramStreams(packets.value);
	if (!streams.ok) expect.unreachable(streams.error.message);
	return streams.value.map(({ pid }) => pid);
}

describe('readMuxedAudio', () => {
	it('reads every audio track’s language, in the segment’s order', () => {
		// ffprobe: eng, hin, kor, tam, tel on PIDs 0x101 to 0x105.
		expect(readMuxedAudio(fixtureBytes('rigel-segment-head.bin'))).toStrictEqual([
			{ index: 0, language: 'en' },
			{ index: 1, language: 'hi' },
			{ index: 2, language: 'ko' },
			{ index: 3, language: 'ta' },
			{ index: 4, language: 'te' }
		]);
	});

	it('reads none from a segment with one audio track, or one it can’t read', () => {
		expect(readMuxedAudio(fixtureBytes('vega-segment-head.bin'))).toStrictEqual([]);
		expect(readMuxedAudio(new Uint8Array([1, 2, 3]))).toStrictEqual([]);
	});
});

describe('selectMuxedAudio', () => {
	it('lists the chosen track first, the others in their order, without changing the original', () => {
		const segment = fixtureBytes('rigel-segment-head.bin');
		const before = segment.slice();
		const korean = selectMuxedAudio(segment, 2);
		if (!korean.ok) expect.unreachable(korean.error.message);
		expect(streamOrder(korean.value)).toStrictEqual([0x103, 0x100, 0x101, 0x102, 0x104, 0x105]);
		expect(readMuxedAudio(korean.value)[0]).toStrictEqual({ index: 0, language: 'ko' });
		expect(segment).toStrictEqual(before);
		expect(korean.value.length).toBe(segment.length);
	});

	it('writes a valid CRC', () => {
		const korean = selectMuxedAudio(fixtureBytes('rigel-segment-head.bin'), 2);
		if (!korean.ok) expect.unreachable(korean.error.message);
		// The program map table is PID 0x1000, the third packet (after the SDT's and the PAT's); its
		// section follows the pointer field.
		const packet = korean.value.subarray(376, 564);
		expect(((packet[1] ?? 0) & 0x1f) * 256 + (packet[2] ?? 0)).toBe(0x1000);
		const section = packet.subarray(5 + (packet[4] ?? 0));
		const length = ((section[1] ?? 0) & 0x0f) * 256 + (section[2] ?? 0);
		// Over a whole section, its CRC included, the MPEG-2 CRC is zero.
		expect(crc32Mpeg2(section.subarray(0, 3 + length))).toBe(0);
	});

	it('refuses a track the segment doesn’t carry, and bytes that aren’t MPEG-TS', () => {
		const segment = fixtureBytes('rigel-segment-head.bin');
		expect(selectMuxedAudio(segment, 5).ok).toBe(false);
		expect(selectMuxedAudio(new Uint8Array(188), 0).ok).toBe(false);
	});
});

describe('crc32Mpeg2', () => {
	it('gives the CRC-32/MPEG-2 check value', () => {
		expect(crc32Mpeg2(new TextEncoder().encode('123456789'))).toBe(0x0376e6e7);
	});
});
