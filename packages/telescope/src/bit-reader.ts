/**
 * Reading bit fields and Exp-Golomb codes, most significant bit first, as H.264 parameter sets,
 * AAC configurations and MPEG-TS headers store them.
 *
 * @module
 */

/** Longest Exp-Golomb prefix a valid H.264 field uses: its values fit in 32 bits. */
const MAX_EXP_GOLOMB_LEADING_ZEROS = 31;

/**
 * Reads `bytes` bit by bit. Reading past the end never throws: it yields zeros and sets
 * `exhausted`, so a parser reads its fields in a row and checks `exhausted` once before using
 * them. An Exp-Golomb code too long for any valid field also sets it.
 */
export class BitReader {
	readonly #bytes: Uint8Array;
	#position = 0;
	#exhausted = false;

	constructor(bytes: Uint8Array) {
		this.#bytes = bytes;
	}

	/** True once a read went past the end, or met an invalid Exp-Golomb code. */
	get exhausted(): boolean {
		return this.#exhausted;
	}

	/** Reads an unsigned number of `count` bits (at most 32). */
	bits(count: number): number {
		let value = 0;
		for (let index = 0; index < count; index++) value = value * 2 + this.#bit();
		return value;
	}

	/** Reads one bit as a boolean. */
	flag(): boolean {
		return this.#bit() === 1;
	}

	/** Skips `count` bits. */
	skip(count: number): void {
		this.#position += count;
		if (this.#position > this.#bytes.length * 8) this.#exhausted = true;
	}

	/** Reads an unsigned Exp-Golomb code (`ue(v)`). */
	unsignedExpGolomb(): number {
		let leadingZeros = 0;
		while (this.#bit() === 0) {
			if (this.#exhausted || leadingZeros === MAX_EXP_GOLOMB_LEADING_ZEROS) {
				this.#exhausted = true;
				return 0;
			}
			leadingZeros++;
		}
		return 2 ** leadingZeros - 1 + this.bits(leadingZeros);
	}

	/** Reads a signed Exp-Golomb code (`se(v)`). */
	signedExpGolomb(): number {
		const code = this.unsignedExpGolomb();
		return code % 2 === 1 ? (code + 1) / 2 : 0 - code / 2;
	}

	#bit(): number {
		const byte = this.#bytes[this.#position >> 3];
		if (byte === undefined) {
			this.#exhausted = true;
			return 0;
		}
		const bit = (byte >> (7 - (this.#position & 7))) & 1;
		this.#position++;
		return bit;
	}
}
