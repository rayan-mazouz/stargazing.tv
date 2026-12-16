/**
 * A fake embedding model for the understanding's tests: hand-written unit vectors for a few
 * phrases, so that similarities are known in advance.
 * @module
 */

import type { PhraseEmbedding } from './concept-index.ts';

/** A model knowing only `vectors`' phrases, each normalized to unit length. */
export function fakeEmbedding(
	vectors: Readonly<Record<string, readonly number[]>>
): PhraseEmbedding {
	return {
		embed(text) {
			const vector = vectors[text];
			if (vector === undefined) return undefined;
			const length = Math.hypot(...vector);
			return Float32Array.from(vector, (value) => value / length);
		}
	};
}
