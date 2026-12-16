/**
 * Tests of static embeddings on a tiny model written by hand: a text's vector is the mean of its
 * tokens' dequantized rows, normalized, and similarity is the cosine.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { StaticEmbedding, similarity } from './static-embedding.ts';

// Rows dequantized: cat (3, 4) × 1, dog (2, 0) × 0.5 = (1, 0), zero (5, 5) × 0 = (0, 0).
const embedding = new StaticEmbedding({
	dimensions: 2,
	vocabulary: new Map([
		['cat', 0],
		['dog', 1],
		['zero', 2]
	]),
	scales: Float32Array.of(1, 0.5, 0),
	matrix: Int8Array.of(3, 4, 2, 0, 5, 5)
});

describe('StaticEmbedding', () => {
	it('normalizes a token row to unit length', () => {
		const vector = embedding.embed('cat');
		expect(vector?.[0]).toBeCloseTo(0.6, 6);
		expect(vector?.[1]).toBeCloseTo(0.8, 6);
	});

	it('averages the rows of several tokens, then normalizes', () => {
		// Mean of (3, 4) and (1, 0): (2, 2), whose unit vector is (√½, √½).
		const vector = embedding.embed('Cat, dog!');
		expect(vector?.[0]).toBeCloseTo(Math.SQRT1_2, 6);
		expect(vector?.[1]).toBeCloseTo(Math.SQRT1_2, 6);
	});

	it('counts a token as often as it appears', () => {
		// Mean of (3, 4), (1, 0) and (1, 0): (5/3, 4/3), whose unit vector is (5, 4) / √41.
		const vector = embedding.embed('cat dog dog');
		expect(vector?.[0]).toBeCloseTo(5 / Math.sqrt(41), 6);
		expect(vector?.[1]).toBeCloseTo(4 / Math.sqrt(41), 6);
	});

	it('has no vector for text without a known token, or whose rows add to zero', () => {
		expect(embedding.embed('')).toBeUndefined();
		expect(embedding.embed('unicorn')).toBeUndefined();
		expect(embedding.embed('zero')).toBeUndefined();
	});
});

describe('similarity', () => {
	it('is the dot product of two unit vectors', () => {
		const cat = embedding.embed('cat');
		const dog = embedding.embed('dog');
		if (cat === undefined || dog === undefined) throw new Error('both words are known');
		expect(similarity(cat, dog)).toBeCloseTo(0.6, 6);
		expect(similarity(cat, cat)).toBeCloseTo(1, 6);
	});
});
