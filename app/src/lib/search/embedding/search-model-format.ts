/**
 * The layout of the search model file (`static/search/search-model.bin`), shared by its reader
 * in the app and its writer in `scripts/generate-search-model.ts`. The file starts with the byte
 * length of a JSON header (an unsigned 32-bit little-endian integer), then the header, then three
 * sections the header locates by absolute byte offset: the vocabulary (the tokens in id order,
 * UTF-8, one per line), one scale per token (32-bit little-endian floats), and the embedding
 * matrix quantized to one signed byte per value, row by row (a token's value is its byte times
 * its scale). See `docs/architecture/search.md`.
 * @module
 */

import * as v from 'valibot';

/** The format name the header carries. */
export const SEARCH_MODEL_FORMAT = 'stargazing-search-model';

/** The only version of the format this app writes and reads. */
export const SEARCH_MODEL_VERSION = 0;

/** The bytes before the header, holding its length. */
export const HEADER_LENGTH_BYTES = 4;

/** The longest header a reader accepts, far above the real one's hundred-odd bytes. */
export const MAX_HEADER_BYTES = 4096;

/** The largest magnitude of a quantized value: a row's largest value maps to ±127. */
export const QUANTIZED_MAX = 127;

const sectionSchema = v.object({
	offset: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
	length: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
});

/** A section of the file: where it starts and how many bytes it holds. */
export type SearchModelSection = v.InferOutput<typeof sectionSchema>;

/** The header's format name and version, read before the rest so a mismatch names both. */
export const searchModelVersionSchema = v.object({
	format: v.literal(SEARCH_MODEL_FORMAT),
	version: v.pipe(v.number(), v.safeInteger())
});

/** The header of the current version. */
export const searchModelHeaderSchema = v.object({
	format: v.literal(SEARCH_MODEL_FORMAT),
	version: v.literal(SEARCH_MODEL_VERSION),
	dimensions: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
	tokenCount: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
	sections: v.object({
		vocabulary: sectionSchema,
		scales: sectionSchema,
		matrix: sectionSchema
	})
});

/** The header of the current version. */
export type SearchModelHeader = v.InferOutput<typeof searchModelHeaderSchema>;
