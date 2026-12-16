/**
 * The text normalization of BERT's tokenizer, as Hugging Face's `BertNormalizer` does it with
 * the search model's settings (`clean_text`, `handle_chinese_chars`, `lowercase`, and accents
 * stripped since `strip_accents` follows `lowercase`), in the same order: control characters
 * dropped and whitespace turned into spaces, spaces put around CJK ideographs, accents removed
 * (NFD, then every nonspacing mark dropped), then lowercase.
 * @module
 */

/**
 * Control and other invisible characters (Unicode's category C, and the replacement
 * character), but tab, line feed and carriage return, which count as whitespace.
 */
const CONTROL = /[^\t\n\r\P{C}]|�/gu;

const WHITESPACE = /\p{White_Space}/gu;

/**
 * CJK ideographs, BERT's "Chinese characters" (written by every CJK language, unlike Hangul
 * and kana): each becomes a word of its own. The ranges are Hugging Face's.
 */
const CJK_IDEOGRAPH =
	/[\u{4E00}-\u{9FFF}\u{3400}-\u{4DBF}\u{20000}-\u{2A6DF}\u{2A700}-\u{2B73F}\u{2B740}-\u{2B81F}\u{2B920}-\u{2CEAF}\u{F900}-\u{FAFF}\u{2F800}-\u{2FA1F}]/gu;

const NONSPACING_MARK = /\p{Mn}/gu;

/** `text` normalized as BERT's tokenizer does before splitting it into words. */
export function normalizeBertText(text: string): string {
	return (
		text
			.replace(CONTROL, '')
			.replace(WHITESPACE, ' ')
			.replace(CJK_IDEOGRAPH, ' $& ')
			.normalize('NFD')
			.replace(NONSPACING_MARK, '')
			// Lowercased character by character, as Hugging Face does: a capital sigma always
			// becomes `σ`, where `toLowerCase` makes a word's last one `ς`.
			.replaceAll('Σ', 'σ')
			.toLowerCase()
	);
}
