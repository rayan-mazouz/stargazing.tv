/**
 * Static word embeddings, as Model2Vec computes them: a text's vector is the mean of its tokens'
 * rows, scaled to unit length. No neural network runs: embedding a phrase is a few table lookups
 * and additions. Two texts' similarity is the cosine of their vectors.
 * @module
 */

import type { SearchModel } from './search-model-reader.ts';
import { WordPieceTokenizer } from './word-piece-tokenizer.ts';

/** Turns text into vectors of the search model. */
export class StaticEmbedding {
	readonly #model: SearchModel;
	readonly #tokenizer: WordPieceTokenizer;

	constructor(model: SearchModel) {
		this.#model = model;
		this.#tokenizer = new WordPieceTokenizer(model.vocabulary);
	}

	/**
	 * The unit vector of `text`: the mean of its tokens' rows, normalized, or `undefined` when
	 * the text holds no known token. Rows are dequantized as they are added, so nothing but the
	 * returned vector is allocated per text beyond its tokens.
	 */
	embed(text: string): Float32Array | undefined {
		const { dimensions, scales, matrix } = this.#model;
		const vector = new Float32Array(dimensions);
		// The sum rather than the mean: dividing by the token count changes no direction, and
		// the vector is normalized below.
		for (const id of this.#tokenizer.tokenIds(text)) {
			const scale = scales[id] ?? 0;
			const rowStart = id * dimensions;
			for (let index = 0; index < dimensions; index++) {
				vector[index] = (vector[index] ?? 0) + (matrix[rowStart + index] ?? 0) * scale;
			}
		}
		let squares = 0;
		for (const value of vector) squares += value * value;
		if (squares === 0) return undefined;
		const length = Math.sqrt(squares);
		for (let index = 0; index < dimensions; index++) vector[index] = (vector[index] ?? 0) / length;
		return vector;
	}
}

/** The cosine similarity of two unit vectors of the same model: 1 for the same direction. */
export function similarity(first: Float32Array, second: Float32Array): number {
	let product = 0;
	for (let index = 0; index < first.length; index++) {
		product += (first[index] ?? 0) * (second[index] ?? 0);
	}
	return product;
}
