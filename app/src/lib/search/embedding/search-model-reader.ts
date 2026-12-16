/**
 * Reads the search model file (see `search-model-format.ts`): checks its header, format name,
 * version and section bounds, then returns the vocabulary as a map from token to id, the scales
 * and the quantized matrix. The matrix is a view on the file's own bytes, never copied. Every
 * failure is a value naming what is wrong.
 * @module
 */

import * as v from 'valibot';
import { failure, success, type Result } from '#lib/result.ts';
import {
	HEADER_LENGTH_BYTES,
	MAX_HEADER_BYTES,
	SEARCH_MODEL_VERSION,
	searchModelHeaderSchema,
	searchModelVersionSchema,
	type SearchModelSection
} from './search-model-format.ts';

/** The model a search embedding is computed from. */
export interface SearchModel {
	/** The values in each token's row. */
	readonly dimensions: number;
	/** Each token's id, its row in the matrix. */
	readonly vocabulary: ReadonlyMap<string, number>;
	/** Each row's scale. */
	readonly scales: Float32Array;
	/** The rows, one after the other: a value is its byte times its row's scale. */
	readonly matrix: Int8Array;
}

/** Reads the model in `bytes`, or says why it can't. */
export function parseSearchModel(bytes: ArrayBuffer): Result<SearchModel, string> {
	if (bytes.byteLength < HEADER_LENGTH_BYTES) return failure('the file is shorter than its header');
	const view = new DataView(bytes);
	const headerLength = view.getUint32(0, true);
	if (headerLength > MAX_HEADER_BYTES) return failure('the header is too long');
	if (HEADER_LENGTH_BYTES + headerLength > bytes.byteLength) {
		return failure('the file ends inside its header');
	}
	const header = readHeader(new Uint8Array(bytes, HEADER_LENGTH_BYTES, headerLength));
	if (!header.ok) return header;
	const { dimensions, tokenCount, sections } = header.value;
	const size = checkSizes(header.value, bytes.byteLength);
	if (size !== undefined) return failure(size);

	const vocabulary = readVocabulary(
		new Uint8Array(bytes, sections.vocabulary.offset, sections.vocabulary.length),
		tokenCount
	);
	if (!vocabulary.ok) return vocabulary;
	// Copied through a DataView: the file is little-endian whatever the device, and the section
	// needn't be aligned for a Float32Array view.
	const scales = new Float32Array(tokenCount);
	for (let row = 0; row < tokenCount; row++) {
		scales[row] = view.getFloat32(sections.scales.offset + row * 4, true);
	}
	const matrix = new Int8Array(bytes, sections.matrix.offset, tokenCount * dimensions);
	return success({ dimensions, vocabulary: vocabulary.value, scales, matrix });
}

function readHeader(
	bytes: Uint8Array
): Result<v.InferOutput<typeof searchModelHeaderSchema>, string> {
	let header: unknown;
	try {
		header = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
	} catch {
		return failure('the header is not JSON');
	}
	const version = v.safeParse(searchModelVersionSchema, header);
	if (!version.success) return failure('the file is not a search model');
	if (version.output.version !== SEARCH_MODEL_VERSION) {
		return failure(
			`the search model is version ${String(version.output.version)}, and this app reads version ${String(SEARCH_MODEL_VERSION)}`
		);
	}
	const parsed = v.safeParse(searchModelHeaderSchema, header);
	return parsed.success ? success(parsed.output) : failure('the header is invalid');
}

/** What is wrong with the header's sizes and bounds, or `undefined` when they hold. */
function checkSizes(
	{ dimensions, tokenCount, sections }: v.InferOutput<typeof searchModelHeaderSchema>,
	fileLength: number
): string | undefined {
	const outside = (section: SearchModelSection): boolean =>
		section.offset + section.length > fileLength;
	if (outside(sections.vocabulary) || outside(sections.scales) || outside(sections.matrix)) {
		return 'a section ends past the end of the file';
	}
	if (sections.scales.length !== tokenCount * 4) return 'the scales do not match the token count';
	if (sections.matrix.length !== tokenCount * dimensions) {
		return 'the matrix does not match the token count and dimensions';
	}
	return undefined;
}

function readVocabulary(
	bytes: Uint8Array,
	tokenCount: number
): Result<ReadonlyMap<string, number>, string> {
	let text: string;
	try {
		text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		return failure('the vocabulary is not UTF-8');
	}
	const tokens = text.split('\n');
	if (tokens.length !== tokenCount) return failure('the vocabulary does not match the token count');
	const vocabulary = new Map<string, number>();
	for (const [id, token] of tokens.entries()) {
		if (token === '' || vocabulary.has(token)) {
			return failure('the vocabulary holds an empty or repeated token');
		}
		vocabulary.set(token, id);
	}
	return success(vocabulary);
}
