/**
 * Every concept the search understands, by its phrases: the curated concepts (see
 * `curated-concepts`) and TMDB's common keywords. A phrase of a query finds its concept by name
 * first, then, with an embedding model, by meaning: the concept whose phrase lies nearest it
 * ("spaceship" finds the "spaceship" keyword, "zombies" the "zombie" one, "frightening" horror).
 * A keyword brings its near neighbours along ("space": "outer space", "space travel"), any of which
 * a title may carry, but never a broader one of fewer words ("time travel" doesn't bring "travel").
 * A phrase of several words matches by meaning only a concept of as many words or more: one of
 * its words alone would lose the others ("dark knight" isn't "knight", "romantic korean drama"
 * isn't "korean drama"). Without the model, phrases match by
 * name alone.
 * @module
 */

import type { Concept, NamedConcept } from './concept.ts';
import { normalizedPhrase, wordKey } from './query-words.ts';

/** Turns a phrase into a unit vector: the search's embedding model. */
export interface PhraseEmbedding {
	/** `text`'s vector, unit length, or `undefined` when the model knows none of its words. */
	embed(text: string): Float32Array | undefined;
}

/** One of TMDB's keywords, by id and name. */
export interface NamedKeyword {
	readonly id: number;
	readonly name: string;
}

/** A concept a phrase found, and how close the phrase was to its name (1 for the name itself). */
export interface ConceptMatch {
	readonly concept: Concept;
	readonly score: number;
}

/**
 * How near a one-word phrase must be to a concept's phrase to mean it. Measured on the model:
 * a word and its plural or its synonym score 0.75 to 0.95 ("dogs" and "dog" 0.91, "undead" and
 * "zombie" 0.79), related but different words 0.4 to 0.7 ("cowboys" and "football" 0.36,
 * "ghost" and "horror" 0.36).
 */
export const WORD_MATCH_THRESHOLD = 0.75;

/**
 * How near a phrase of several words must be to mean a concept: higher, so that a phrase doesn't
 * match a concept for one of its words alone ("korean zombie" isn't the "zombie" keyword; each of
 * its words finds its own concept).
 */
export const PHRASE_MATCH_THRESHOLD = 0.85;

/** How much less near than the best keyword another keyword may be to join it. */
export const NEIGHBOUR_KEYWORD_MARGIN = 0.08;

/** The most keywords one phrase stands for. */
export const MAXIMUM_KEYWORDS_PER_PHRASE = 6;

/** A phrase of the index, and what it names. */
interface Entry {
	readonly phrase: string;
	/** How many words the phrase has. */
	readonly wordCount: number;
	readonly concept: Concept;
	/** The keyword the phrase is the name of, for keyword entries. */
	readonly keyword?: number | undefined;
}

/** The key two phrases share when they are the same but for plurals. */
function phraseKey(phrase: string): string {
	return phrase.split(' ').map(wordKey).join(' ');
}

/** The concepts the search understands, by their phrases. */
export class ConceptIndex {
	readonly #entries: readonly Entry[];
	readonly #byPhrase: ReadonlyMap<string, readonly Entry[]>;
	readonly #embedding: PhraseEmbedding | undefined;
	/** The entries' vectors, one after the other, made on the first match by meaning. */
	#vectors: { readonly values: Float32Array; readonly dimensions: number } | undefined;

	constructor(
		curated: readonly NamedConcept[],
		keywords: readonly NamedKeyword[],
		embedding?: PhraseEmbedding
	) {
		const entries: Entry[] = [];
		for (const { phrases, concept } of curated) {
			for (const phrase of phrases) entries.push({ phrase, wordCount: wordCount(phrase), concept });
		}
		for (const keyword of keywords) {
			const phrase = normalizedPhrase(keyword.name);
			if (phrase !== '') {
				entries.push({
					phrase,
					wordCount: wordCount(phrase),
					concept: { keywords: [keyword.id] },
					keyword: keyword.id
				});
			}
		}
		const byPhrase = new Map<string, Entry[]>();
		for (const entry of entries) {
			const key = phraseKey(entry.phrase);
			byPhrase.set(key, [...(byPhrase.get(key) ?? []), entry]);
		}
		this.#entries = entries;
		this.#byPhrase = byPhrase;
		this.#embedding = embedding;
	}

	/** Whether `words` (a normalized phrase's words) are the name of a concept, plurals aside. */
	names(words: readonly string[]): boolean {
		return this.#byPhrase.has(phraseKey(words.join(' ')));
	}

	/**
	 * The concept `words` (a normalized phrase's words) mean, if any: a curated concept named so, or
	 * the keywords named so (plurals aside) with their neighbours, or with the model, the nearest
	 * concept close enough. Without `byMeaning`, by name alone, a keyword without its neighbours:
	 * matching by meaning scores the phrase against every concept, the costly part.
	 */
	match(words: readonly string[], byMeaning = true): ConceptMatch | undefined {
		const phrase = words.join(' ');
		const named = this.#byPhrase.get(phraseKey(phrase)) ?? [];
		const curated = named.find((entry) => entry.keyword === undefined);
		if (curated !== undefined) return { concept: curated.concept, score: 1 };
		const vector = byMeaning ? this.#embedding?.embed(phrase) : undefined;
		const namedKeywords = named.flatMap((entry) =>
			entry.keyword === undefined ? [] : [entry.keyword]
		);
		if (namedKeywords.length > 0) {
			const neighbours = vector === undefined ? [] : this.#nearestKeywords(vector, 1, words.length);
			return { concept: { keywords: unique([...namedKeywords, ...neighbours]) }, score: 1 };
		}
		if (vector === undefined) return undefined;
		return this.#nearest(vector, words.length);
	}

	/**
	 * The concept nearest `vector` (a phrase of `phraseWords` words), near enough for its length;
	 * a keyword with its neighbours.
	 */
	#nearest(vector: Float32Array, phraseWords: number): ConceptMatch | undefined {
		const threshold = phraseWords > 1 ? PHRASE_MATCH_THRESHOLD : WORD_MATCH_THRESHOLD;
		const scores = this.#scores(vector);
		let best: { readonly entry: Entry; readonly score: number } | undefined;
		for (const [index, entry] of this.#entries.entries()) {
			const score = scores[index] ?? 0;
			if (phraseWords > 1 && entry.wordCount < phraseWords) continue;
			if (score >= threshold && (best === undefined || score > best.score)) {
				best = { entry, score };
			}
		}
		if (best === undefined) return undefined;
		if (best.entry.keyword === undefined) return { concept: best.entry.concept, score: best.score };
		return {
			concept: { keywords: this.#nearestKeywords(vector, best.score, phraseWords, scores) },
			score: best.score
		};
	}

	/**
	 * The keywords nearest `vector` (a phrase of `phraseWords` words), nearest first: those of as
	 * many words or more, within the margin of `best` (the nearest one's score) and above the word
	 * threshold, at most {@link MAXIMUM_KEYWORDS_PER_PHRASE}.
	 */
	#nearestKeywords(
		vector: Float32Array,
		best: number,
		phraseWords: number,
		scores: Float32Array = this.#scores(vector)
	): number[] {
		const floor = Math.max(WORD_MATCH_THRESHOLD, best - NEIGHBOUR_KEYWORD_MARGIN);
		const near: { readonly keyword: number; readonly score: number }[] = [];
		for (const [index, entry] of this.#entries.entries()) {
			const score = scores[index] ?? 0;
			if (entry.keyword !== undefined && entry.wordCount >= phraseWords && score >= floor)
				near.push({ keyword: entry.keyword, score });
		}
		return unique(
			near.toSorted((first, second) => second.score - first.score).map((each) => each.keyword)
		).slice(0, MAXIMUM_KEYWORDS_PER_PHRASE);
	}

	/** Each entry's similarity to `vector` (the dot product of unit vectors). */
	#scores(vector: Float32Array): Float32Array {
		const { values, dimensions } = this.#entryVectors(vector.length);
		const scores = new Float32Array(this.#entries.length);
		for (let entry = 0; entry < scores.length; entry += 1) {
			let sum = 0;
			const offset = entry * dimensions;
			for (let dimension = 0; dimension < dimensions; dimension += 1) {
				sum += (values[offset + dimension] ?? 0) * (vector[dimension] ?? 0);
			}
			scores[entry] = sum;
		}
		return scores;
	}

	/** The entries' vectors, made once; an entry the model knows no word of has a zero vector. */
	#entryVectors(dimensions: number): {
		readonly values: Float32Array;
		readonly dimensions: number;
	} {
		if (this.#vectors?.dimensions === dimensions) return this.#vectors;
		const values = new Float32Array(this.#entries.length * dimensions);
		for (const [index, entry] of this.#entries.entries()) {
			const vector = this.#embedding?.embed(entry.phrase);
			if (vector?.length === dimensions) values.set(vector, index * dimensions);
		}
		this.#vectors = { values, dimensions };
		return this.#vectors;
	}
}

function wordCount(phrase: string): number {
	return phrase.split(' ').length;
}

function unique(ids: readonly number[]): number[] {
	return [...new Set(ids)];
}
