/**
 * Tests of AES-128 segment decryption on a known vector: the first block is NIST SP 800-38A's
 * F.2.1 (CBC-AES128), followed by one more byte and its PKCS#7 padding, encrypted with OpenSSL.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { decryptSegment, importSegmentKey } from './segment-decryption.ts';

function hex(text: string): Uint8Array<ArrayBuffer> {
	return Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}

const KEY = hex('2b7e151628aed2a6abf7158809cf4f3c');
const IV = hex('000102030405060708090a0b0c0d0e0f');
const PLAIN = hex('6bc1bee22e409f96e93d7e117393172a47');
const ENCRYPTED = hex('7649abac8119b246cee98e9b12e9197dd68e6a0a23e2ab383fcbc6b2e8abc504');

describe('decryptSegment', () => {
	it('decrypts a known vector and removes its padding', async () => {
		const key = await importSegmentKey(KEY);
		if (key === undefined) expect.unreachable('the key is 16 bytes');
		const result = await decryptSegment(ENCRYPTED, key, IV);
		expect(result).toStrictEqual({ ok: true, value: PLAIN });
	});

	it('fails on a wrong IV, whose padding comes out invalid, and on a truncated segment', async () => {
		const key = await importSegmentKey(KEY);
		if (key === undefined) expect.unreachable('the key is 16 bytes');
		const wrongIv = await decryptSegment(ENCRYPTED.slice(16), key, IV);
		expect(wrongIv.ok).toBe(false);
		const truncated = await decryptSegment(ENCRYPTED.slice(0, 20), key, IV);
		expect(truncated).toStrictEqual({ ok: false, error: 'undecryptable' });
	});

	it('refuses a key that is not 16 bytes', async () => {
		expect(await importSegmentKey(hex('2b7e1516'))).toBeUndefined();
	});
});
