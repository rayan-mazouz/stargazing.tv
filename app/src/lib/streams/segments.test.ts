/**
 * Tests of segment unwrapping: a PNG-wrapped segment gives its video data, any other segment
 * stays as it is, and a broken PNG is unusable.
 * @module
 */

import { expect, it } from 'vitest';
import { unwrappedSegment } from './segments.ts';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A PNG chunk: 4-byte length, 4-byte type, the data, a 4-byte CRC (not checked). */
function chunk(type: string, data: readonly number[]): number[] {
	const length = data.length;
	return [
		(length >>> 24) & 0xff,
		(length >>> 16) & 0xff,
		(length >>> 8) & 0xff,
		length & 0xff,
		...new TextEncoder().encode(type),
		...data,
		0,
		0,
		0,
		0
	];
}

/** The bytes as a buffer of their own. */
function buffer(bytes: readonly number[]): ArrayBuffer {
	return new Uint8Array(bytes).buffer;
}

it('unwraps the MPEG-TS data hidden in a PNG’s tsDa chunk', () => {
	const ts = [0x47, 0x40, 0x11, 0x10];
	const png = buffer([...PNG_SIGNATURE, ...chunk('IHDR', [0, 0, 0, 1]), ...chunk('tsDa', ts)]);
	const unwrapped = unwrappedSegment(png);
	expect(unwrapped === undefined ? undefined : [...new Uint8Array(unwrapped)]).toEqual(ts);
});

it('gives any other segment back as it is', () => {
	const fragment = buffer([0, 0, 0, 8, 0x6d, 0x6f, 0x6f, 0x66]);
	expect(unwrappedSegment(fragment)).toBe(fragment);
});

it('refuses a PNG without the video chunk', () => {
	expect(unwrappedSegment(buffer([...PNG_SIGNATURE, ...chunk('IHDR', [0])]))).toBeUndefined();
});
