/**
 * Makes search understanding's embedding model, `static/search/search-model.bin`, from Model2Vec's
 * `minishlab/potion-base-4M` (MIT licence) on Hugging Face, pinned to one revision and checked
 * against the files' SHA-256: reads its WordPiece vocabulary from `tokenizer.json` and its
 * embedding matrix from `model.safetensors`, checks both match what the app's tokenizer and
 * reader implement, and writes them in our own format with each row quantized to signed bytes
 * (see `docs/architecture/search.md`). Run by hand with `just generate-search-model`; the app
 * never calls Hugging Face.
 * @module
 */

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import * as v from 'valibot';
import {
	CONTINUING_SUBWORD_PREFIX,
	MAX_WORD_CHARACTERS
} from '#lib/search/embedding/word-piece-tokenizer.ts';
import { encodeSearchModel, quantizeRows } from '#lib/search/embedding/search-model-writer.ts';

/** The model's repository on Hugging Face, and the commit its files are read at. */
const REPOSITORY = 'minishlab/potion-base-4M';
const REVISION = '9b3cff412d30be9ae8603fe10224c224f3401869';

/** The files read, with the SHA-256 of their content at `REVISION`. */
const TOKENIZER = {
	name: 'tokenizer.json',
	sha256: 'e67e803f624fb4d67dea1c730d06e1067e1b14d830e2c2202569e3ef0f70bb50'
};
const SAFETENSORS = {
	name: 'model.safetensors',
	sha256: '8a7140edd17ffab30ddcff1135eda127df57abfae856203dbd7b3d061295c31a'
};

/** The values in each token's row. */
const DIMENSIONS = 128;

const outputFile = new URL('../static/search/search-model.bin', import.meta.url);

/**
 * The parts of `tokenizer.json` the app's tokenizer implements: any other setting would change
 * how text is split, so the script refuses it rather than write a model the app misreads.
 */
const tokenizerSchema = v.object({
	normalizer: v.object({
		type: v.literal('BertNormalizer'),
		clean_text: v.literal(true),
		handle_chinese_chars: v.literal(true),
		strip_accents: v.null(),
		lowercase: v.literal(true)
	}),
	pre_tokenizer: v.object({ type: v.literal('BertPreTokenizer') }),
	model: v.object({
		type: v.literal('WordPiece'),
		unk_token: v.literal('[UNK]'),
		continuing_subword_prefix: v.literal(CONTINUING_SUBWORD_PREFIX),
		max_input_chars_per_word: v.literal(MAX_WORD_CHARACTERS),
		// Valibot's records skip keys like `prototype` and `constructor`, which are tokens here:
		// the vocabulary is read entry by entry instead.
		vocab: v.unknown()
	})
});

const tokenIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

const safetensorsHeaderSchema = v.object({
	embeddings: v.object({
		dtype: v.literal('F32'),
		shape: v.tuple([v.pipe(v.number(), v.safeInteger()), v.literal(DIMENSIONS)]),
		data_offsets: v.tuple([
			v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
			v.pipe(v.number(), v.safeInteger(), v.minValue(0))
		])
	})
});

async function download({ name, sha256 }: { name: string; sha256: string }): Promise<Uint8Array> {
	const url = `https://huggingface.co/${REPOSITORY}/resolve/${REVISION}/${name}`;
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${name}: Hugging Face answered ${String(response.status)}`);
	const bytes = new Uint8Array(await response.arrayBuffer());
	const digest = createHash('sha256').update(bytes).digest('hex');
	if (digest !== sha256) throw new Error(`${name}: SHA-256 ${digest}, expected ${sha256}`);
	return bytes;
}

/** The vocabulary's tokens in id order, checked to number them 0 to n − 1 exactly once. */
function readTokens(bytes: Uint8Array): string[] {
	const { model } = v.parse(tokenizerSchema, JSON.parse(new TextDecoder().decode(bytes)));
	if (typeof model.vocab !== 'object' || model.vocab === null) throw new Error('no vocabulary');
	const tokens: string[] = [];
	for (const [token, value] of Object.entries(model.vocab)) {
		const id = v.parse(tokenIdSchema, value);
		// The file holds one token per line.
		if (token === '' || token.includes('\n')) throw new Error(`token ${String(id)} is unusable`);
		if (tokens[id] !== undefined) throw new Error(`id ${String(id)} is used twice`);
		tokens[id] = token;
	}
	// `tokens` is sparse where an id is missing: holes read as `undefined`.
	for (let id = 0; id < tokens.length; id++) {
		if (tokens[id] === undefined) throw new Error(`the vocabulary skips id ${String(id)}`);
	}
	return tokens;
}

/** The embedding matrix, checked to hold one row of `DIMENSIONS` values per token. */
function readMatrix(bytes: Uint8Array, tokenCount: number): Float32Array {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const headerLength = Number(view.getBigUint64(0, true));
	const header = v.parse(
		safetensorsHeaderSchema,
		JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerLength)))
	);
	const { shape, data_offsets: offsets } = header.embeddings;
	if (shape[0] !== tokenCount) {
		throw new Error(`the matrix has ${String(shape[0])} rows for ${String(tokenCount)} tokens`);
	}
	const dataStart = 8 + headerLength + offsets[0];
	const valueCount = tokenCount * DIMENSIONS;
	if (offsets[1] - offsets[0] !== valueCount * 4 || 8 + headerLength + offsets[1] > bytes.length) {
		throw new Error('the matrix data does not match its shape');
	}
	const values = new Float32Array(valueCount);
	for (let index = 0; index < valueCount; index++) {
		values[index] = view.getFloat32(dataStart + index * 4, true);
	}
	return values;
}

const tokens = readTokens(await download(TOKENIZER));
const values = readMatrix(await download(SAFETENSORS), tokens.length);
const file = encodeSearchModel(tokens, DIMENSIONS, quantizeRows(values, DIMENSIONS));
mkdirSync(new URL('./', outputFile), { recursive: true });
writeFileSync(outputFile, file);
process.stdout.write(
	`wrote ${outputFile.pathname}: ${String(tokens.length)} tokens, ${String(file.length)} bytes\n`
);
