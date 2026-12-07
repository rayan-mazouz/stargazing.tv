/**
 * Tests of H.264 sequence parameter sets, on the providers' recorded ones: codec strings,
 * cropped picture sizes, frame rates, HDR, and the parameter sets it refuses.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { parseSequenceParameterSet } from '../src/h264.ts';

/**
 * Sequence parameter sets as recorded, emulation prevention bytes included. Expected values
 * come from FFmpeg's `trace_headers` over the same bytes.
 */
const NEBULA_INCEPTION = '674d4032965280510113f2e022000007d200017701c00000225500000302255137797050';
const NEBULA_SQUID_GAME = '67640028ac2b200f0044fcb808800001f480005dc07000000fbc500000a7d8c5de5c14';
const POLARIS_TOP_GUN = '674d4028e4280f0040fcf80b50101014000003000400000301e03c60c658';
const LIGHT_INCEPTION =
	'67640028ac2ca501e0089f97016a020202800001f480005dc07000000f424000005f5e11779447c70a4580';

function bytes(hex: string): Uint8Array {
	return Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}

describe('parseSequenceParameterSet', () => {
	it("reads Nebula's Main profile at level 5.0, 2592×1080 cropped from 1088 rows", () => {
		expect(parseSequenceParameterSet(bytes(NEBULA_INCEPTION))).toStrictEqual({
			ok: true,
			value: { codec: 'avc1.4d4032', width: 2592, height: 1080, frameRate: 23.976, hdr: false }
		});
	});

	it('reads a High profile parameter set, with its chroma format and bit depths', () => {
		expect(parseSequenceParameterSet(bytes(NEBULA_SQUID_GAME))).toStrictEqual({
			ok: true,
			value: { codec: 'avc1.640028', width: 1920, height: 1080, frameRate: 23.976, hdr: false }
		});
	});

	it("reads Polaris's 60 frames per second and 1012 rows", () => {
		expect(parseSequenceParameterSet(bytes(POLARIS_TOP_GUN))).toStrictEqual({
			ok: true,
			value: { codec: 'avc1.4d4028', width: 1920, height: 1012, frameRate: 60, hdr: false }
		});
	});

	it('tells HDR from its PQ transfer function', () => {
		const sdr = bytes(LIGHT_INCEPTION);
		expect(parseSequenceParameterSet(sdr)).toMatchObject({ ok: true, value: { hdr: false } });
		// transfer_characteristics sits at bits 119 to 126: 1 (BT.709) becomes 16 (PQ).
		const pq = sdr.slice();
		pq[15] = 0x20;
		expect(parseSequenceParameterSet(pq)).toStrictEqual({
			ok: true,
			value: { codec: 'avc1.640028', width: 1920, height: 1080, frameRate: 23.976, hdr: true }
		});
	});

	it('refuses another NAL unit, or a parameter set cut short', () => {
		const picture = parseSequenceParameterSet(bytes('68eb8f20'));
		expect(picture.ok || picture.error).toStrictEqual({
			kind: 'invalidResponse',
			message: 'H.264: not a sequence parameter set'
		});
		const cut = parseSequenceParameterSet(bytes(NEBULA_INCEPTION).subarray(0, 8));
		expect(cut.ok || cut.error).toStrictEqual({
			kind: 'invalidResponse',
			message: 'H.264: sequence parameter set is cut short'
		});
		expect(parseSequenceParameterSet(new Uint8Array()).ok).toBe(false);
	});
});
