/**
 * Decrypting AES-128 segments (RFC 8216, 4.3.2.4): each segment is encrypted whole with
 * AES-128-CBC and PKCS#7 padding, under a 16-byte key served beside the stream, with the IV its
 * playlist declares or the segment's media sequence number (telescope works the IV out). The
 * cipher is Web Crypto's: nothing here implements cryptography.
 * @module
 */

import { failure, success, type Result } from '#lib/result.ts';

/** The length of an AES-128 key, and of a block. */
export const AES_128_KEY_BYTES = 16;

/** The key served at a playlist's key URL, ready to decrypt, or `undefined` when it isn't 16 bytes. */
export async function importSegmentKey(
	bytes: Uint8Array<ArrayBuffer>
): Promise<CryptoKey | undefined> {
	if (bytes.byteLength !== AES_128_KEY_BYTES) return undefined;
	return crypto.subtle.importKey('raw', bytes, { name: 'AES-CBC' }, false, ['decrypt']);
}

/**
 * The plain bytes of a segment encrypted under `key` and `iv`, or a failure when they don't
 * decrypt (a wrong key, or a segment cut short: its padding is invalid).
 */
export async function decryptSegment(
	data: Uint8Array<ArrayBuffer>,
	key: CryptoKey,
	iv: Uint8Array<ArrayBuffer>
): Promise<Result<Uint8Array<ArrayBuffer>, 'undecryptable'>> {
	try {
		const plain = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, data);
		return success(new Uint8Array(plain));
	} catch {
		return failure('undecryptable');
	}
}
