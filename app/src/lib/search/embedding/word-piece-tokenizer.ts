/**
 * BERT's WordPiece tokenizer, as the search model's `tokenizer.json` describes it: the text
 * normalized and split into words, then each word into the longest tokens of the vocabulary
 * from its start, the ones after the first written with the `##` prefix. A word that can't be
 * split entirely, or longer than 100 characters, is unknown; Model2Vec drops unknown words
 * rather than embedding BERT's `[UNK]` token, and adds no special tokens, so neither does this.
 * @module
 */

import { normalizeBertText } from './bert-normalizer.ts';
import { splitBertWords } from './bert-pre-tokenizer.ts';

/** The prefix of a token that continues a word. */
export const CONTINUING_SUBWORD_PREFIX = '##';

/** The longest word split into tokens, in characters; a longer one is unknown. */
export const MAX_WORD_CHARACTERS = 100;

/** Splits text into the ids of a vocabulary's tokens. */
export class WordPieceTokenizer {
	readonly #vocabulary: ReadonlyMap<string, number>;
	/** The longest token, in UTF-16 code units: no piece of a word is looked up past it. */
	readonly #longestToken: number;

	constructor(vocabulary: ReadonlyMap<string, number>) {
		this.#vocabulary = vocabulary;
		let longest = 0;
		for (const token of vocabulary.keys()) longest = Math.max(longest, token.length);
		this.#longestToken = longest;
	}

	/** The ids of the tokens of `text`, in order, without its unknown words. */
	tokenIds(text: string): number[] {
		const ids: number[] = [];
		for (const word of splitBertWords(normalizeBertText(text))) this.#addWord(word, ids);
		return ids;
	}

	#addWord(word: string, ids: number[]): void {
		if (word.length > MAX_WORD_CHARACTERS && countCodePoints(word) > MAX_WORD_CHARACTERS) return;
		const wordStart = ids.length;
		let start = 0;
		while (start < word.length) {
			let end = Math.min(word.length, start + this.#longestToken);
			let id: number | undefined;
			// Pieces are cut at UTF-16 code units: one ending inside a surrogate pair is never a
			// token, so the search moves on to a shorter one, and every match ends on a character.
			for (; end > start; end--) {
				const piece = word.slice(start, end);
				id = this.#vocabulary.get(start === 0 ? piece : CONTINUING_SUBWORD_PREFIX + piece);
				if (id !== undefined) break;
			}
			if (id === undefined) {
				ids.length = wordStart;
				return;
			}
			ids.push(id);
			start = end;
		}
	}
}

/**
 * The characters of `text` as Hugging Face counts them, in code points: every UTF-16 code unit
 * but the low surrogates, which complete their pair (the normalizer drops unpaired ones).
 */
function countCodePoints(text: string): number {
	let count = 0;
	for (let index = 0; index < text.length; index++) {
		const unit = text.charCodeAt(index);
		if (unit < 0xdc00 || unit > 0xdfff) count++;
	}
	return count;
}
