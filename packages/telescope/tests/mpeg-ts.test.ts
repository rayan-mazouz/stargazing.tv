/**
 * Tests of MPEG-TS segment heads: Polaris's recorded segments, a parameter set split across
 * packets, heads cut before the codecs, and malformed or unknown streams.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { parseTransportStreamHead } from '../src/mpeg-ts.ts';
import type { Result } from '../src/result.ts';
import { detectSegmentFormat } from '../src/segments.ts';
import { fixtureBytes } from './helpers.ts';

/** The MPEG-TS data at the start of a recorded PNG-wrapped segment. */
function unwrappedHead(name: string): Uint8Array {
	const format = detectSegmentFormat(fixtureBytes(name));
	if (!format.ok) expect.unreachable(format.reason);
	return format.value.data;
}

/** The message of a failed result; fails the test on a success. */
function failureOf(result: Result<unknown>): string {
	if (result.ok) expect.unreachable('expected a failure');
	expect(result.error.kind).toBe('invalidResponse');
	return result.error.message;
}

/** Polaris's Top Gun: Maverick parameter set (1920×1012, a timing without a fixed frame rate). */
const TOP_GUN_SPS = [
	0x67, 0x4d, 0x40, 0x28, 0xe4, 0x28, 0x0f, 0x00, 0x40, 0xfc, 0xf8, 0x0b, 0x50, 0x10, 0x10, 0x14,
	0x00, 0x00, 0x03, 0x00, 0x04, 0x00, 0x00, 0x03, 0x01, 0xe0, 0x3c, 0x60, 0xc6, 0x58
];
const VIDEO_PID = 0x100;

/**
 * One 188-byte packet: the payload, after an adaptation field of stuffing bytes when it is
 * shorter than 184 bytes.
 */
function packet(pid: number, unitStart: boolean, payload: readonly number[]): number[] {
	const header = [0x47, (unitStart ? 0x40 : 0) | (pid >> 8), pid & 0xff];
	const stuffing = 184 - payload.length;
	if (stuffing === 0) return [...header, 0x10, ...payload];
	const adaptation =
		stuffing === 1 ? [0] : [stuffing - 1, 0x00, ...new Array<number>(stuffing - 2).fill(0xff)];
	return [...header, 0x30, ...adaptation, ...payload];
}

/** A program association table naming one program, whose map table is on PID 0x1000. */
const ASSOCIATION = packet(
	0,
	true,
	[0x00, 0x00, 0xb0, 0x0d, 0x00, 0x01, 0xc1, 0x00, 0x00, 0x00, 0x01, 0xf0, 0x00, 0, 0, 0, 0]
);

/** A program map table listing one video stream of `streamType` on `VIDEO_PID`. */
function programMap(streamType: number): number[] {
	return packet(0x1000, true, [
		0x00,
		0x02,
		0xb0,
		0x12,
		0x00,
		0x01,
		0xc1,
		0x00,
		0x00,
		0xe1,
		0x00,
		0xf0,
		0x00,
		streamType,
		0xe1,
		0x00,
		0xf0,
		0x00,
		0,
		0,
		0,
		0
	]);
}

/**
 * A video PES packet holding an access unit delimiter, `TOP_GUN_SPS` and a picture parameter
 * set, split so the parameter set starts 6 bytes before the end of the first packet.
 */
function splitVideo(): number[] {
	const pes = [
		...[0x00, 0x00, 0x01, 0xe0, 0x00, 0x00, 0x80, 0x80, 0x05, 0x21, 0x00, 0x01, 0x00, 0x01],
		...[0x00, 0x00, 0x00, 0x01, 0x09, 0xf0],
		...[0x00, 0x00, 0x00, 0x01, ...TOP_GUN_SPS],
		...[0x00, 0x00, 0x00, 0x01, 0x68, 0xe9, 0x38]
	];
	return [...packet(VIDEO_PID, true, pes.slice(0, 30)), ...packet(VIDEO_PID, false, pes.slice(30))];
}

describe('parseTransportStreamHead', () => {
	it("reads Polaris's H.264 video and AAC audio", () => {
		expect(parseTransportStreamHead(unwrappedHead('polaris-segment-head.bin'))).toStrictEqual({
			ok: true,
			value: {
				video: {
					codec: 'avc1.4d4028',
					width: 1920,
					height: 1080,
					frameRate: undefined,
					hdr: false
				},
				audio: { codec: 'mp4a.40.2', channels: 2 }
			}
		});
		expect(parseTransportStreamHead(unwrappedHead('polaris-top-gun-head.bin'))).toStrictEqual({
			ok: true,
			value: {
				video: {
					codec: 'avc1.4d4028',
					width: 1920,
					height: 1012,
					frameRate: undefined,
					hdr: false
				},
				audio: { codec: 'mp4a.40.2', channels: 2 }
			}
		});
	});

	it('reassembles a parameter set split across packets, after an adaptation field', () => {
		const head = new Uint8Array([...ASSOCIATION, ...programMap(0x1b), ...splitVideo()]);
		expect(parseTransportStreamHead(head)).toStrictEqual({
			ok: true,
			value: {
				video: {
					codec: 'avc1.4d4028',
					width: 1920,
					height: 1012,
					frameRate: undefined,
					hdr: false
				},
				audio: undefined
			}
		});
	});

	it('assumes AAC-LC when the head ends before the first ADTS header', () => {
		// The audio's first packet is the 20th of Breaking Bad's segment.
		const head = unwrappedHead('polaris-segment-head.bin').subarray(0, 19 * 188);
		expect(parseTransportStreamHead(head)).toMatchObject({
			ok: true,
			value: { audio: { codec: 'mp4a.40.2', channels: undefined } }
		});
	});

	it('ignores a last packet cut short, and fails when the head ends before the parameter set', () => {
		const head = unwrappedHead('polaris-segment-head.bin');
		expect(parseTransportStreamHead(head.subarray(0, 8000)).ok).toBe(true);
		expect(failureOf(parseTransportStreamHead(head.subarray(0, 2 * 188)))).toBe(
			'MPEG-TS: malformed or missing PES packet'
		);
		const withoutParameterSet = new Uint8Array([
			...ASSOCIATION,
			...programMap(0x1b),
			...packet(VIDEO_PID, true, [0x00, 0x00, 0x01, 0xe0, 0x00, 0x00, 0x80, 0x00, 0x00, 0x09])
		]);
		expect(failureOf(parseTransportStreamHead(withoutParameterSet))).toBe(
			'MPEG-TS: no sequence parameter set in the bytes read'
		);
	});

	it('refuses malformed packets and tables', () => {
		const head = unwrappedHead('polaris-segment-head.bin');
		const unsynced = head.slice();
		unsynced[188] = 0;
		expect(failureOf(parseTransportStreamHead(unsynced))).toBe('MPEG-TS: lost the sync byte');
		expect(failureOf(parseTransportStreamHead(new TextEncoder().encode('x'.repeat(400))))).toBe(
			'MPEG-TS: lost the sync byte'
		);
		expect(failureOf(parseTransportStreamHead(head.subarray(188)))).toBe(
			'MPEG-TS: no program association table'
		);
		const brokenMap = programMap(0x1b);
		// The table id, after the pointer field, at the start of the last 22 bytes.
		brokenMap[188 - 22 + 1] = 0x05;
		expect(
			failureOf(parseTransportStreamHead(new Uint8Array([...ASSOCIATION, ...brokenMap])))
		).toBe('MPEG-TS: malformed program map table');
		const longAdaptation = packet(VIDEO_PID, true, [1]);
		longAdaptation[4] = 200;
		expect(failureOf(parseTransportStreamHead(new Uint8Array(longAdaptation)))).toBe(
			'MPEG-TS: adaptation field runs past its packet'
		);
	});

	it("refuses video it can't describe", () => {
		const head = new Uint8Array([...ASSOCIATION, ...programMap(0x24), ...splitVideo()]);
		expect(failureOf(parseTransportStreamHead(head))).toBe(
			'MPEG-TS: unknown video stream type 0x24'
		);
	});
});
