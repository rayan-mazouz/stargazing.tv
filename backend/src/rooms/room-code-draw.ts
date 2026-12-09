/**
 * Drawing a new room's code: 40 random bits from `crypto.getRandomValues`, written as 8 symbols
 * of Crockford base32 (AGENTS.md, Room codes).
 * @module
 */

import {
	ROOM_CODE_ALPHABET,
	ROOM_CODE_LENGTH,
	roomCodeSchema,
	type RoomCode
} from '@stargazing/room-protocol';
import * as v from 'valibot';

/** The bits each symbol holds. */
const BITS_PER_SYMBOL = 5;

/** A random room code, from `bytes` (5 random bytes; the tests give their own). */
export function roomCodeFromBytes(bytes: Uint8Array): RoomCode {
	let value = 0n;
	for (const byte of bytes) value = (value << 8n) | BigInt(byte);
	let code = '';
	for (let index = ROOM_CODE_LENGTH - 1; index >= 0; index--) {
		const symbol = Number((value >> BigInt(index * BITS_PER_SYMBOL)) & 31n);
		code += ROOM_CODE_ALPHABET[symbol] ?? '';
	}
	return v.parse(roomCodeSchema, code);
}

/** A new random room code. */
export function drawRoomCode(): RoomCode {
	return roomCodeFromBytes(
		crypto.getRandomValues(new Uint8Array((ROOM_CODE_LENGTH * BITS_PER_SYMBOL) / 8))
	);
}
