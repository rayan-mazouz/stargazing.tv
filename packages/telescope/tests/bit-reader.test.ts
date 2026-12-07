/**
 * Tests of the bit reader: fixed-width fields, Exp-Golomb codes, and reads past the end.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { BitReader } from '../src/bit-reader.ts';

describe('BitReader', () => {
	it('reads fields across byte boundaries', () => {
		const reader = new BitReader(new Uint8Array([0b1011_0011, 0b1100_0001]));
		expect(reader.bits(3)).toBe(0b101);
		expect(reader.flag()).toBe(true);
		expect(reader.bits(8)).toBe(0b0011_1100);
		reader.skip(3);
		expect(reader.flag()).toBe(true);
		expect(reader.exhausted).toBe(false);
	});

	it('reads 32-bit fields', () => {
		const reader = new BitReader(new Uint8Array([0xff, 0xff, 0xff, 0xfe]));
		expect(reader.bits(32)).toBe(4294967294);
	});

	it('reads unsigned and signed Exp-Golomb codes', () => {
		// 1 | 010 | 011 | 00100 | 00101 | 0001000: 0, 1, 2, 3, 4, 7.
		const unsigned = new BitReader(new Uint8Array([0xa6, 0x42, 0x88]));
		expect([1, 2, 3, 4, 5, 6].map(() => unsigned.unsignedExpGolomb())).toStrictEqual([
			0, 1, 2, 3, 4, 7
		]);
		expect(unsigned.exhausted).toBe(false);
		// The same codes as signed values: odd codes positive, even ones negative.
		const signed = new BitReader(new Uint8Array([0xa6, 0x42, 0x88]));
		expect([1, 2, 3, 4, 5, 6].map(() => signed.signedExpGolomb())).toStrictEqual([
			0, 1, -1, 2, -2, 4
		]);
	});

	it('yields zeros and reports exhaustion past the end', () => {
		const reader = new BitReader(new Uint8Array([0xff]));
		expect(reader.bits(9)).toBe(0b1_1111_1110);
		expect(reader.exhausted).toBe(true);
		const skipping = new BitReader(new Uint8Array([0]));
		skipping.skip(9);
		expect(skipping.exhausted).toBe(true);
	});

	it('refuses an Exp-Golomb code longer than any valid field', () => {
		const reader = new BitReader(new Uint8Array(8));
		expect(reader.unsignedExpGolomb()).toBe(0);
		expect(reader.exhausted).toBe(true);
	});
});
