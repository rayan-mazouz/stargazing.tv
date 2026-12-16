/**
 * What a search query asks for, as far as the device understands it alone: its kinds, order and
 * period (see `query-rules`), the title it asks titles to be like, its concepts, and the phrases
 * it couldn't place, which TMDB may still know as a person or a keyword (see `search-titles`).
 *
 * Concepts are found phrase by phrase: the words between two rule words form a run, and each run
 * is covered by its longest phrases that name a concept, by name first ("k drama", "south
 * korea"), then by meaning (see `concept-index`). What no concept covers is left as phrases. A
 * phrase named as a concept keeps its rule words ("new zealand", "talk show", "for kids").
 * @module
 */

import type { TitleKind } from '#lib/catalog/ids.ts';
import type { DiscoverSort } from '#lib/catalog/title-lists.ts';
import type { ReleasePeriod } from '#lib/catalog/topic-lists.ts';
import type { Concept } from './concept.ts';
import type { ConceptIndex } from './concept-index.ts';
import { isJoiningWord, kindOf, periodOf, sortOf, splitLike } from './query-rules.ts';

/** What a query asks for. */
export interface QueryReading {
	/** The kinds of title its words name ("movies"), none when they name none. */
	readonly kinds: readonly TitleKind[];
	readonly sort?: DiscoverSort | undefined;
	readonly released?: ReleasePeriod | undefined;
	readonly concepts: readonly Concept[];
	/** The words of the title it asks titles to be like ("like Inception"). */
	readonly likeTitle?: string | undefined;
	/** The phrases no rule or concept explains, in order. */
	readonly unknownPhrases: readonly string[];
}

/** The longest phrase, in words, matched to a concept. */
export const LONGEST_PHRASE = 4;

/**
 * The most phrases of one query matched by meaning, shorter phrases first; the others match by
 * name alone. Each scores against every concept (about 3,000: a fraction of a millisecond on a
 * desktop, ten times that on a cheap TV), and a long query has dozens of phrases.
 */
export const MAXIMUM_PHRASES_BY_MEANING = 16;

/** A phrase of a run matched to a concept. */
interface Cover {
	readonly start: number;
	readonly length: number;
	readonly concept: Concept;
	readonly score: number;
}

/**
 * The concepts covering `run` (words without rule words), longest phrases first, then the
 * nearest, then the earliest; and the phrases left between them. `budget` holds how many more
 * phrases may match by meaning; phrases are matched shortest first, so single words keep it.
 */
function coverRun(
	run: readonly string[],
	index: ConceptIndex,
	budget: { left: number }
): { readonly concepts: Concept[]; readonly unknown: string[] } {
	const candidates: Cover[] = [];
	for (let length = 1; length <= Math.min(LONGEST_PHRASE, run.length); length += 1) {
		for (let start = 0; start + length <= run.length; start += 1) {
			const byMeaning = budget.left > 0;
			if (byMeaning) budget.left -= 1;
			const match = index.match(run.slice(start, start + length), byMeaning);
			if (match !== undefined) candidates.push({ start, length, ...match });
		}
	}
	candidates.sort(
		(first, second) =>
			second.length - first.length || second.score - first.score || first.start - second.start
	);
	const covered: (Cover | undefined)[] = run.map(() => undefined);
	for (const candidate of candidates) {
		const span = covered.slice(candidate.start, candidate.start + candidate.length);
		if (span.some((cover) => cover !== undefined)) continue;
		covered.fill(candidate, candidate.start, candidate.start + candidate.length);
	}
	const concepts: Concept[] = [];
	const unknown: string[] = [];
	let pending: string[] = [];
	for (const [position, word] of run.entries()) {
		const cover = covered[position];
		if (cover === undefined) {
			pending.push(word);
			continue;
		}
		if (pending.length > 0) unknown.push(pending.join(' '));
		pending = [];
		if (cover.start === position) concepts.push(cover.concept);
	}
	if (pending.length > 0) unknown.push(pending.join(' '));
	return { concepts, unknown };
}

/** The intersection of two periods: the later start and the earlier end. */
function narrowed(
	first: ReleasePeriod | undefined,
	second: ReleasePeriod | undefined
): ReleasePeriod | undefined {
	if (first === undefined) return second;
	if (second === undefined) return first;
	const from =
		first.from === undefined || (second.from !== undefined && second.from > first.from)
			? second.from
			: first.from;
	const until =
		first.until === undefined || (second.until !== undefined && second.until < first.until)
			? second.until
			: first.until;
	return { from, until };
}

/**
 * The length of the longest phrase of several words starting at `position` of `words` that names
 * a concept, or 0.
 */
function namedPhraseLength(
	words: readonly string[],
	position: number,
	index: ConceptIndex
): number {
	for (let length = LONGEST_PHRASE; length >= 2; length -= 1) {
		if (position + length > words.length) continue;
		if (index.names(words.slice(position, position + length))) return length;
	}
	return 0;
}

/** What `words` (a normalized query) ask for, with the concepts `index` knows. */
export function readQuery(words: readonly string[], index: ConceptIndex): QueryReading {
	const { before, likeTitle } = splitLike(words);
	const kinds = new Set<TitleKind>();
	let sort: DiscoverSort | undefined;
	let released: ReleasePeriod | undefined;
	const runs: string[][] = [[]];
	const yearsAllowed = words.length > 1;
	for (let position = 0; position < before.length; position += 1) {
		const phraseLength = namedPhraseLength(before, position, index);
		if (phraseLength > 0) {
			runs.at(-1)?.push(...before.slice(position, position + phraseLength));
			position += phraseLength - 1;
			continue;
		}
		const word = before[position] ?? '';
		const kind = kindOf(word);
		const wordSort = sortOf(word);
		const period = periodOf(word, yearsAllowed);
		// "show me something funny" asks for nothing but funny titles.
		const showMe = word === 'show' && before[position + 1] === 'me';
		if (kind !== undefined && !showMe) kinds.add(kind);
		if (wordSort !== undefined) sort ??= wordSort;
		if (period !== undefined) released = narrowed(released, period);
		if (
			kind !== undefined ||
			wordSort !== undefined ||
			period !== undefined ||
			isJoiningWord(word)
		) {
			runs.push([]);
			continue;
		}
		runs.at(-1)?.push(word);
	}
	const concepts: Concept[] = [];
	const unknownPhrases: string[] = [];
	const budget = { left: MAXIMUM_PHRASES_BY_MEANING };
	for (const run of runs) {
		if (run.length === 0) continue;
		const covered = coverRun(run, index, budget);
		concepts.push(...covered.concepts);
		unknownPhrases.push(...covered.unknown);
	}
	for (const concept of concepts) released = narrowed(released, concept.released);
	return {
		kinds: [...kinds],
		sort,
		released,
		concepts,
		likeTitle: likeTitle?.join(' '),
		unknownPhrases
	};
}
