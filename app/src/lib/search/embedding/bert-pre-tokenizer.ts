/**
 * The word splitting of BERT's tokenizer, as Hugging Face's `BertPreTokenizer` does it:
 * whitespace separates words and is dropped, and every punctuation character is a word of its
 * own. Punctuation is Unicode's category P and every ASCII punctuation character (which adds
 * `$ + < = > ^ ` | ~`, symbols to Unicode).
 * @module
 */

const WORD_OR_PUNCTUATION = /[^\p{White_Space}\p{P}$+<=>^`|~]+|[\p{P}$+<=>^`|~]/gu;

/** The words of `text`, already normalized, in order. */
export function splitBertWords(text: string): string[] {
	return text.match(WORD_OR_PUNCTUATION) ?? [];
}
