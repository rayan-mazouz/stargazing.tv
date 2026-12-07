/**
 * Room codes: the 8 characters of Crockford base32 that name a watch-together room, in their
 * canonical form (upper case, no dashes) and in the grouped form people read and type
 * (`7KQ2-M9XD`). Parsing is as forgiving as Crockford's specification asks: any case,
 * dashes anywhere, and the letters the alphabet leaves out read as the digits they look like
 * (`I` and `L` as `1`, `O` as `0`). The app (the code field, invite links), the website (the
 * invite page) and the backend (room creation) all read codes through {@link parseRoomCode}.
 * @module
 */

import * as v from 'valibot';

/** Crockford's base32 alphabet: the digits, and the letters but `I`, `L`, `O` and `U`. */
export const ROOM_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** How many symbols a room code has: 8 symbols of 5 bits, 40 random bits. */
export const ROOM_CODE_LENGTH = 8;

/** How many symbols each group of the displayed form holds. */
export const ROOM_CODE_GROUP_LENGTH = 4;

/**
 * The longest input {@link parseRoomCode} reads: a code with a dash between every two symbols,
 * and more. Anything longer is refused before it is read symbol by symbol.
 */
const MAX_INPUT_LENGTH = 2 * ROOM_CODE_LENGTH;

/**
 * Every character a code may be typed with, and the symbol it stands for: each symbol in either
 * case, and the look-alike letters Crockford's decoding maps to digits. `U` is not in the
 * alphabet and maps to nothing, as the specification says.
 */
const SYMBOLS: ReadonlyMap<string, string> = new Map([
	...Array.from(ROOM_CODE_ALPHABET).flatMap((symbol) => [
		[symbol, symbol] as const,
		[symbol.toLowerCase(), symbol] as const
	]),
	...Array.from('IiLl', (letter) => [letter, '1'] as const),
	...Array.from('Oo', (letter) => [letter, '0'] as const)
]);

/**
 * A room code in its canonical form (8 symbols of the alphabet, upper case, no dashes), as
 * messages carry it: anything else, a dashed or lower-case code included, is refused. Text a
 * person typed or a link carried is read with {@link parseRoomCode} instead.
 */
export const roomCodeSchema = v.pipe(
	v.string(),
	v.regex(/^[0-9A-HJKMNP-TV-Z]{8}$/, 'expected 8 symbols of Crockford base32'),
	v.brand('RoomCode')
);

/** A room code in its canonical form, created only by {@link parseRoomCode} or {@link roomCodeSchema}. */
export type RoomCode = v.InferOutput<typeof roomCodeSchema>;

/** Why an input isn't a room code. */
export type RoomCodeError =
	/** A character that is neither a symbol, a look-alike letter, nor a dash. */
	| { readonly kind: 'invalidCharacter' }
	/** Every character is valid, but there are not exactly 8 symbols. */
	| { readonly kind: 'invalidLength' };

/** The result of {@link parseRoomCode}. */
export type RoomCodeResult =
	| { readonly ok: true; readonly value: RoomCode }
	| { readonly ok: false; readonly error: RoomCodeError };

/**
 * Reads a room code as a person may type it or a link may carry it: any case, dashes anywhere
 * (they are ignored), `I`, `L` and `O` read as `1`, `1` and `0`. Anything else (spaces, `U`,
 * other characters) is refused.
 *
 * @example
 * parseRoomCode('7kq2-m9xd'); // { ok: true, value: '7KQ2M9XD' }
 * parseRoomCode('7KQ2-M9X'); // { ok: false, error: { kind: 'invalidLength' } }
 */
export function parseRoomCode(input: string): RoomCodeResult {
	if (input.length > MAX_INPUT_LENGTH) return { ok: false, error: { kind: 'invalidLength' } };
	let symbols = '';
	for (const character of input) {
		if (character === '-') continue;
		const symbol = SYMBOLS.get(character);
		if (symbol === undefined) return { ok: false, error: { kind: 'invalidCharacter' } };
		symbols += symbol;
	}
	const result = v.safeParse(roomCodeSchema, symbols);
	if (!result.success) return { ok: false, error: { kind: 'invalidLength' } };
	return { ok: true, value: result.output };
}

/**
 * The form a room code is shown in: its symbols in groups of four, joined by dashes.
 *
 * @example
 * formatRoomCode(code); // '7KQ2-M9XD'
 */
export function formatRoomCode(code: RoomCode): string {
	const groups: string[] = [];
	for (let start = 0; start < code.length; start += ROOM_CODE_GROUP_LENGTH) {
		groups.push(code.slice(start, start + ROOM_CODE_GROUP_LENGTH));
	}
	return groups.join('-');
}
