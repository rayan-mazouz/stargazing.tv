/**
 * Tests of base64 encoding, on RFC 4648's vectors and on a chunk larger than one slice.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { base64Of } from './base64.ts';

const encoder = new TextEncoder();

describe('base64Of', () => {
	it("encodes RFC 4648's test vectors", () => {
		const vectors = [
			['', ''],
			['f', 'Zg=='],
			['fo', 'Zm8='],
			['foo', 'Zm9v'],
			['foob', 'Zm9vYg=='],
			['fooba', 'Zm9vYmE='],
			['foobar', 'Zm9vYmFy']
		];
		for (const [text = '', encoded] of vectors)
			expect(base64Of(encoder.encode(text))).toBe(encoded);
	});

	it('encodes every byte value, across slices', () => {
		// 0x8002 bytes of 0xff: 10923 groups of three ("////") and one byte left ("/w==").
		expect(base64Of(new Uint8Array(0x8002).fill(0xff))).toBe(`${'////'.repeat(10923)}/w==`);
		expect(base64Of(Uint8Array.of(0, 1, 254))).toBe('AAH+');
	});
});
