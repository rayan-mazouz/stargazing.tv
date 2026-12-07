/**
 * Tests of room code parsing and formatting: the canonical and grouped forms, Crockford's
 * forgiving decoding, every input that must be refused, and the canonical form's schema.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { formatRoomCode, parseRoomCode, ROOM_CODE_ALPHABET, roomCodeSchema } from './room-code.ts';

/** The code an input reads as, or the kind of error. */
function read(input: string): string {
	const result = parseRoomCode(input);
	return result.ok ? result.value : result.error.kind;
}

describe('ROOM_CODE_ALPHABET', () => {
	it("is Crockford's base32: 32 symbols, without I, L, O and U", () => {
		expect(ROOM_CODE_ALPHABET).toHaveLength(32);
		expect(ROOM_CODE_ALPHABET).not.toMatch(/[ILOU]/);
	});
});

describe('parseRoomCode', () => {
	it.each([
		['the canonical form', '7KQ2M9XD', '7KQ2M9XD'],
		['the grouped form', '7KQ2-M9XD', '7KQ2M9XD'],
		['lower case', '7kq2-m9xd', '7KQ2M9XD'],
		['mixed case', '7Kq2m9Xd', '7KQ2M9XD'],
		['dashes anywhere', '7-KQ2M9X-D', '7KQ2M9XD'],
		['repeated dashes', '7KQ2--M9XD', '7KQ2M9XD'],
		['I, i, L and l as 1', 'IiLl0000', '11110000'],
		['O and o as 0', 'Oo111111', '00111111'],
		['the first symbols of the alphabet', '01234567', '01234567'],
		['the middle of the alphabet', '89ABCDEF', '89ABCDEF'],
		['more of the alphabet', 'GHJKMNPQ', 'GHJKMNPQ'],
		['the last symbols of the alphabet', 'RSTVWXYZ', 'RSTVWXYZ']
	])('reads %s', (_case, input, code) => {
		expect(read(input)).toBe(code);
	});

	it.each([
		['U, which the alphabet leaves out', '7KQ2-M9XU'],
		['a space', '7KQ2 M9XD'],
		['surrounding spaces', ' 7KQ2M9XD '],
		['an underscore', '7KQ2_M9XD'],
		['a dotless i, which upper-cases to I', '7KQ2M9Xı'],
		['a full-width digit', '７KQ2M9XD'],
		['a slash', '7KQ2/M9XD']
	])('refuses %s as an invalid character', (_case, input) => {
		expect(read(input)).toBe('invalidCharacter');
	});

	it.each([
		['an empty input', ''],
		['dashes only', '---'],
		['7 symbols', '7KQ2-M9X'],
		['9 symbols', '7KQ2-M9XD-4'],
		['12 symbols', '7KQ2-M9XD-4TJR'],
		['an input longer than any code', `${'-'.repeat(20)}7KQ2M9XD`]
	])('refuses %s as the wrong length', (_case, input) => {
		expect(read(input)).toBe('invalidLength');
	});
});

describe('formatRoomCode', () => {
	it('groups the symbols by four', () => {
		const result = parseRoomCode('7kq2m9xd');
		expect(result.ok && formatRoomCode(result.value)).toBe('7KQ2-M9XD');
	});
});

describe('roomCodeSchema', () => {
	it('accepts the canonical form only', () => {
		expect(v.is(roomCodeSchema, '7KQ2M9XD')).toBe(true);
		for (const input of ['7kq2m9xd', '7KQ2-M9XD', '7KQ2M9XU', 'IKQ2M9XD', '7KQ2M9X', 7]) {
			expect(v.is(roomCodeSchema, input), String(input)).toBe(false);
		}
	});
});
