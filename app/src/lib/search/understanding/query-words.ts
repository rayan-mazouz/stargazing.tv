/**
 * A search query as words: lowercase, without accents, apostrophes or punctuation ("K-Drama" and
 * "kdrama" stay apart, "80's" reads "80s", "Amélie" reads "amelie"), the form every rule and
 * concept of the search's understanding compares.
 * @module
 */

/** The words of `text`, normalized. */
export function queryWords(text: string): readonly string[] {
	return text
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/['’`]/g, '')
		.replace(/&/g, ' and ')
		.split(/[^\p{L}\p{N}]+/u)
		.filter((word) => word !== '');
}

/** `text` as one normalized phrase: its words joined by single spaces. */
export function normalizedPhrase(text: string): string {
	return queryWords(text).join(' ');
}

/**
 * The key `word` compares by, the same for a word and its plural ("train" and "trains",
 * "comedy" and "comedies", "movie" and "movies" all share theirs). It isn't always a word itself
 * ("movie" has the key "movy"). Words of three letters or less, and those ending in "ss", are
 * their own key ("bus", "boss").
 */
export function wordKey(word: string): string {
	if (word.length <= 3 || word.endsWith('ss')) return word;
	if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
	if (word.endsWith('ie')) return `${word.slice(0, -2)}y`;
	if (word.endsWith('s')) return word.slice(0, -1);
	return word;
}

/** Whether two lists of words are the same, a plural matching its singular. */
export function sameWords(first: readonly string[], second: readonly string[]): boolean {
	return (
		first.length === second.length &&
		first.every((word, index) => wordKey(word) === wordKey(second[index] ?? ''))
	);
}
