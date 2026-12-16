/**
 * Writes the search model file from a vocabulary and its float embedding matrix: each row
 * quantized to signed bytes with a scale of its own, then laid out as `search-model-format.ts`
 * describes. Used by `scripts/generate-search-model.ts` and by the reader's tests; the app only
 * reads the file.
 * @module
 */

import {
	HEADER_LENGTH_BYTES,
	QUANTIZED_MAX,
	SEARCH_MODEL_FORMAT,
	SEARCH_MODEL_VERSION,
	type SearchModelHeader
} from './search-model-format.ts';

/** A matrix quantized row by row: a value is `matrix[index] * scales[row]`. */
export interface QuantizedMatrix {
	readonly scales: Float32Array;
	readonly matrix: Int8Array;
}

/**
 * Quantizes `values` (rows of `dimensions` floats, one after the other) to one signed byte per
 * value: each row's scale is its largest magnitude over 127, and each value its rounded quotient
 * by that scale. A row of zeros keeps a scale of 0.
 */
export function quantizeRows(values: Float32Array, dimensions: number): QuantizedMatrix {
	const rowCount = values.length / dimensions;
	const scales = new Float32Array(rowCount);
	const matrix = new Int8Array(values.length);
	for (let row = 0; row < rowCount; row++) {
		const start = row * dimensions;
		let largest = 0;
		for (let index = start; index < start + dimensions; index++) {
			largest = Math.max(largest, Math.abs(values[index] ?? 0));
		}
		const scale = largest / QUANTIZED_MAX;
		scales[row] = scale;
		if (scale === 0) continue;
		for (let index = start; index < start + dimensions; index++) {
			matrix[index] = Math.round((values[index] ?? 0) / scale);
		}
	}
	return { scales, matrix };
}

/** The file's bytes for `tokens` (in id order) and their quantized rows of `dimensions` values. */
export function encodeSearchModel(
	tokens: readonly string[],
	dimensions: number,
	{ scales, matrix }: QuantizedMatrix
): Uint8Array<ArrayBuffer> {
	const vocabulary = new TextEncoder().encode(tokens.join('\n'));
	const sectionsLength = vocabulary.length + scales.length * 4 + matrix.length;
	// The header holds its sections' offsets, which depend on its own length: lay it out again
	// until that length settles (only the offsets' digit counts can change it).
	let headerBytes = new Uint8Array();
	for (;;) {
		const start = HEADER_LENGTH_BYTES + headerBytes.length;
		const next = encodeHeader(tokens.length, dimensions, start, vocabulary.length, scales, matrix);
		const settled = next.length === headerBytes.length;
		headerBytes = next;
		if (settled) break;
	}
	const start = HEADER_LENGTH_BYTES + headerBytes.length;
	const file = new Uint8Array(start + sectionsLength);
	const view = new DataView(file.buffer);
	view.setUint32(0, headerBytes.length, true);
	file.set(headerBytes, HEADER_LENGTH_BYTES);
	file.set(vocabulary, start);
	const scalesStart = start + vocabulary.length;
	scales.forEach((scale, row) => {
		view.setFloat32(scalesStart + row * 4, scale, true);
	});
	file.set(
		new Uint8Array(matrix.buffer, matrix.byteOffset, matrix.length),
		scalesStart + scales.length * 4
	);
	return file;
}

function encodeHeader(
	tokenCount: number,
	dimensions: number,
	start: number,
	vocabularyLength: number,
	scales: Float32Array,
	matrix: Int8Array
): Uint8Array<ArrayBuffer> {
	const scalesOffset = start + vocabularyLength;
	const header: SearchModelHeader = {
		format: SEARCH_MODEL_FORMAT,
		version: SEARCH_MODEL_VERSION,
		dimensions,
		tokenCount,
		sections: {
			vocabulary: { offset: start, length: vocabularyLength },
			scales: { offset: scalesOffset, length: scales.length * 4 },
			matrix: { offset: scalesOffset + scales.length * 4, length: matrix.length }
		}
	};
	return new TextEncoder().encode(JSON.stringify(header));
}
