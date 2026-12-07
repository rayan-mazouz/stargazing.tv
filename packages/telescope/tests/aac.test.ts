/**
 * Tests of AAC configurations: `esds` descriptors (Nebula's recorded one, and hand-made ones for
 * other object types and escapes) and ADTS headers.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { findAdtsHeader, parseElementaryStreamDescriptor } from '../src/aac.ts';

/** Nebula's `esds` payload, after its version and flags (descriptor sizes on 4 bytes). */
const NEBULA_ESDS =
	'0380808025000200048080801740150000000002ee000002ee000580808005119056e500068080800102';

function bytes(hex: string): Uint8Array {
	return Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}

/** An `esds` payload with one-byte descriptor sizes, an object type and an AudioSpecificConfig. */
function esds(objectType: number, audioSpecificConfig: readonly number[]): Uint8Array {
	const specificInfo = [0x05, audioSpecificConfig.length, ...audioSpecificConfig];
	const decoderConfig = [objectType, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...specificInfo];
	const elementaryStream = [0, 1, 0, 0x04, decoderConfig.length, ...decoderConfig];
	return new Uint8Array([0x03, elementaryStream.length, ...elementaryStream]);
}

describe('parseElementaryStreamDescriptor', () => {
	it("reads Nebula's AAC-LC stereo", () => {
		expect(parseElementaryStreamDescriptor(bytes(NEBULA_ESDS), 2)).toStrictEqual({
			ok: true,
			value: { codec: 'mp4a.40.2', channels: 2 }
		});
	});

	it('reads escaped object types, explicit frequencies and the sample entry channels', () => {
		// Object type 31 + 10 = 42 (xHE-AAC), frequency index 3, channel configuration 2.
		expect(parseElementaryStreamDescriptor(esds(0x40, [0xf9, 0x46, 0x40]), 6)).toStrictEqual({
			ok: true,
			value: { codec: 'mp4a.40.42', channels: 2 }
		});
		// HE-AAC (5), an explicit 24-bit frequency, channel configuration 0: the sample entry says.
		expect(
			parseElementaryStreamDescriptor(esds(0x40, [0x2f, 0x80, 0xbb, 0x80, 0x00]), 6)
		).toStrictEqual({ ok: true, value: { codec: 'mp4a.40.5', channels: 6 } });
	});

	it('names other audio by its object type indication', () => {
		expect(parseElementaryStreamDescriptor(esds(0x6b, []), 2)).toStrictEqual({
			ok: true,
			value: { codec: 'mp4a.6B', channels: 2 }
		});
	});

	it('refuses missing or cut descriptors', () => {
		const messageOf = (payload: Uint8Array): string | undefined => {
			const result = parseElementaryStreamDescriptor(payload, 2);
			return result.ok ? undefined : result.error.message;
		};
		expect(messageOf(bytes(NEBULA_ESDS).subarray(0, 20))).toBe('esds: no ES descriptor');
		expect(messageOf(new Uint8Array([0x03, 0x03, 0, 1, 0]))).toBe('esds: no decoder configuration');
		expect(messageOf(esds(0x40, []).subarray(0, 20))).toBe('esds: no ES descriptor');
		expect(messageOf(esds(0x40, [0x10]))).toBe('esds: AudioSpecificConfig is cut short or invalid');
		expect(messageOf(esds(0x40, [0, 0]))).toBe('esds: AudioSpecificConfig is cut short or invalid');
	});
});

describe('findAdtsHeader', () => {
	it("finds Polaris's first ADTS header after other bytes", () => {
		expect(findAdtsHeader(bytes('12ff00fff14c8014fffc'))).toStrictEqual({
			codec: 'mp4a.40.2',
			channels: 2
		});
	});

	it('ignores sync words with a non-zero layer or an invalid frequency', () => {
		expect(findAdtsHeader(bytes('fff74c8014fffc'))).toBeUndefined();
		expect(findAdtsHeader(bytes('fff17c8014fffc'))).toBeUndefined();
		expect(findAdtsHeader(bytes('fff14c'))).toBeUndefined();
	});
});
