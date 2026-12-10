/**
 * Tests of drawing room codes: 40 bits written as 8 symbols of Crockford base32.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { drawRoomCode, roomCodeFromBytes } from './room-code-draw.ts';

describe('roomCodeFromBytes', () => {
	it('writes 40 bits as 8 symbols, most significant first', () => {
		expect(roomCodeFromBytes(new Uint8Array([0, 0, 0, 0, 0]))).toBe('00000000');
		expect(roomCodeFromBytes(new Uint8Array([255, 255, 255, 255, 255]))).toBe('ZZZZZZZZ');
		// 00001 00010 00011 00100 00101 00110 00111 01000
		expect(roomCodeFromBytes(new Uint8Array([0x08, 0x86, 0x42, 0x98, 0xe8]))).toBe('12345678');
	});
});

describe('drawRoomCode', () => {
	it('draws different canonical codes', () => {
		const codes = new Set(Array.from({ length: 100 }, () => drawRoomCode()));
		expect(codes.size).toBe(100);
		for (const code of codes) expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/u);
	});
});
