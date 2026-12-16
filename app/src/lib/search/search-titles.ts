/**
 * Search as the user means it (AGENTS.md, What the interface shows): a query is a title's or a
 * person's name, a description ("k drama", "space movie", "90s action with Tom Cruise",
 * "bollywood"), or both. The results interleave up to three lists, one title from each in turn,
 * each title once:
 *
 * - **Like**: for "like Inception", that title, then TMDB's recommendations for it.
 * - **Name**: what TMDB's search finds by name (titles and people). When the device reads the
 *   whole query as a description, only its first page stays, of well-known titles, exact names and
 *   the people named, since a name search for "k drama" finds obscure titles named so.
 * - **Topic**: the titles about what the query describes (see `reading-topic`), most popular
 *   first: its genres, moods, countries, languages, periods, people and keywords.
 *
 * The device reads the query first (see `query-reading`); the phrases it can't place go to TMDB,
 * which may know them as a person ("tom cruise", "nolan") or a keyword ("submarine"). A query
 * with a phrase nobody places, or when TMDB can't be asked about one, is searched by name alone.
 * @module
 */

import type { CatalogClient } from '#lib/catalog/catalog-client.ts';
import type { CatalogError, CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { TitleKind } from '#lib/catalog/ids.ts';
import type { Page, PageLoader } from '#lib/catalog/list-cursor.ts';
import { mergedFirstPageOf, positionRanked } from '#lib/catalog/merged-list.ts';
import {
	inScope,
	type FoundPerson,
	type SearchResult,
	type SearchScope
} from '#lib/catalog/search.ts';
import { titleSummaryOf } from '#lib/catalog/title-details.ts';
import type { CatalogContext } from '#lib/catalog/tmdb-endpoint.ts';
import { failure, success } from '#lib/result.ts';
import { readQuery } from './understanding/query-reading.ts';
import { queryWords, sameWords, wordKey } from './understanding/query-words.ts';
import { readingTopic, type PlacedPhrase } from './understanding/reading-topic.ts';
import type { SearchUnderstanding } from './understanding/search-understanding.ts';

/** The catalog calls a search makes. */
export type SearchCatalog = Pick<
	CatalogClient,
	'people' | 'search' | 'keywords' | 'topic' | 'movie' | 'series'
>;

/**
 * The votes that make a title well known: kept among the name matches of a query read as a
 * description ("train": Train to Busan, Bullet Train; not the hundred obscure titles named Train).
 */
export const MINIMUM_VOTES_FOR_KNOWN_TITLE = 50;

/** The most phrases of one query sent to TMDB to place: each costs two requests. */
export const MAXIMUM_PLACED_PHRASES = 3;

/**
 * The popularity that makes a person well known enough for a phrase to name them by part of their
 * name ("nolan": Christopher Nolan, 9.8; "keanu": Keanu Reeves, 7.8, before the lesser-known
 * Keanu, 0.1). TMDB gives a few units to a known actor or director, under 1 to most people.
 */
export const MINIMUM_POPULARITY_FOR_PART_OF_A_NAME = 3;

/** How many words longer than a phrase a keyword standing for it may be ("train": "night train"). */
const KEYWORD_EXTRA_WORDS = 1;

/** The most keywords a phrase TMDB placed stands for. */
const MAXIMUM_KEYWORDS_PER_PHRASE = 6;

/** Whether `words` contain every word of `phrase`, plurals aside. */
function containsWords(words: readonly string[], phrase: readonly string[]): boolean {
	const wordKeys = new Set(words.map(wordKey));
	return phrase.every((word) => wordKeys.has(wordKey(word)));
}

/** Whether `name` is `words`, plurals aside. */
function namedExactly(name: string, words: readonly string[]): boolean {
	return sameWords(queryWords(name), words);
}

/**
 * Whether a name match of a query the device read as a description stays: a well-known title, a
 * title of that exact name, or a person whose name holds every word of the query.
 */
function wellKnownOrNamed(words: readonly string[]): (result: SearchResult) => boolean {
	return (result) => {
		if (result.kind === 'person') return containsWords(queryWords(result.name), words);
		return (
			namedExactly(result.name, words) ||
			(result.rating?.voteCount ?? 0) >= MINIMUM_VOTES_FOR_KNOWN_TITLE
		);
	};
}

/**
 * The person `people` (TMDB's people for `words`, most popular first) name: the most popular whose
 * name holds every word, when well known, else one named exactly so.
 */
function namedPerson(
	people: readonly FoundPerson[],
	words: readonly string[]
): FoundPerson | undefined {
	const [first] = people.filter((person) => containsWords(queryWords(person.name), words));
	if (first !== undefined && first.popularity >= MINIMUM_POPULARITY_FOR_PART_OF_A_NAME) {
		return first;
	}
	return people.find((person) => namedExactly(person.name, words));
}

/** A phrase TMDB couldn't be asked about: unplaced, unless the search was aborted. */
function unplaced(error: CatalogError): CatalogResult<PlacedPhrase> {
	return error.kind === 'aborted' ? failure(error) : success({ kind: 'unknown' });
}

/**
 * What TMDB knows `phrase` as: a person (see {@link namedPerson}), else the keyword named so
 * (plurals aside) with those holding all its words and one more ("submarine": "nuclear
 * submarine"), else nothing. A phrase TMDB can't be asked about (offline, an error) is unplaced,
 * so the query is searched by name alone; only an aborted search fails.
 */
async function placePhrase(
	catalog: SearchCatalog,
	phrase: string,
	context: CatalogContext
): Promise<CatalogResult<PlacedPhrase>> {
	const words = queryWords(phrase);
	const [people, keywords] = await Promise.all([
		catalog.people(phrase, context),
		catalog.keywords(phrase, context)
	]);
	if (!people.ok) return unplaced(people.error);
	if (!keywords.ok) return unplaced(keywords.error);
	const person = namedPerson(people.value, words);
	if (person !== undefined) return success({ kind: 'person', id: person.id });
	const named = keywords.value.map((keyword) => ({ ...keyword, words: queryWords(keyword.name) }));
	if (!named.some((keyword) => sameWords(keyword.words, words)))
		return success({ kind: 'unknown' });
	const ids = named
		.filter(
			(keyword) =>
				keyword.words.length <= words.length + KEYWORD_EXTRA_WORDS &&
				containsWords(keyword.words, words)
		)
		.slice(0, MAXIMUM_KEYWORDS_PER_PHRASE)
		.map((keyword) => keyword.id);
	return success({ kind: 'keywords', ids });
}

/**
 * The titles like the one `name` names among `scope`: that title (the match of that exact name,
 * else the first), then TMDB's recommendations for it of `kinds` (any kind when empty: "movies
 * like Dark" asks for movies); `undefined` when no title matches or TMDB can't be asked (then
 * the query is searched by name alone); only an aborted search fails.
 */
async function likeTitles(
	catalog: SearchCatalog,
	name: string,
	kinds: readonly TitleKind[],
	scope: SearchScope,
	context: CatalogContext
): Promise<CatalogResult<readonly SearchResult[] | undefined>> {
	const words = queryWords(name);
	const found = await catalog.search(name, context, 'all', (result) => result.kind !== 'person');
	if (!found.ok) return found.error.kind === 'aborted' ? found : success(undefined);
	const { items } = found.value;
	const match = items.find((result) => namedExactly(result.name, words)) ?? items[0];
	if (match === undefined || match.kind === 'person') return success(undefined);
	const details =
		match.kind === 'movie'
			? await catalog.movie(match.id, context)
			: await catalog.series(match.id, context);
	if (!details.ok) return details.error.kind === 'aborted' ? details : success(undefined);
	const title = titleSummaryOf(details.value);
	const recommendations = details.value.recommendations.filter(
		(recommendation) => kinds.length === 0 || kinds.includes(recommendation.kind)
	);
	const titles = [...(title === undefined ? [] : [title]), ...recommendations];
	return success(titles.filter((result) => inScope(result, scope)));
}

/** The list loaded by `first`, ended after its first page. */
function firstPageOnly(first: PageLoader<SearchResult>): PageLoader<SearchResult> {
	return async (context) => {
		const result = await first(context);
		return result.ok ? success({ items: result.value.items }) : result;
	};
}

/** The first page of what `query` finds among `scope` (see the module's comment). */
export async function searchTitles(
	catalog: SearchCatalog,
	understanding: Pick<SearchUnderstanding, 'index'>,
	query: string,
	scope: SearchScope,
	context: CatalogContext
): Promise<CatalogResult<Page<SearchResult>>> {
	const text = query.trim();
	const words = queryWords(text);
	if (words.length === 0) return catalog.search(text, context, scope);
	const index = await understanding.index();
	if (context.signal.aborted) return failure({ kind: 'aborted' });
	if (index === undefined) return catalog.search(text, context, scope);
	const reading = readQuery(words, index);

	const phrases = reading.unknownPhrases;
	const [placedResults, like] = await Promise.all([
		Promise.all(
			phrases
				.slice(0, MAXIMUM_PLACED_PHRASES)
				.map((phrase) => placePhrase(catalog, phrase, context))
		),
		reading.likeTitle === undefined
			? Promise.resolve(success(undefined))
			: likeTitles(catalog, reading.likeTitle, reading.kinds, scope, context)
	]);
	const placed: PlacedPhrase[] = [];
	for (const result of placedResults) {
		if (!result.ok) return result;
		placed.push(result.value);
	}
	if (phrases.length > MAXIMUM_PLACED_PHRASES) placed.push({ kind: 'unknown' });
	if (!like.ok) return like;
	const likeItems = like.value;
	if (reading.likeTitle !== undefined && likeItems === undefined) placed.push({ kind: 'unknown' });

	const topic = readingTopic(reading, placed, scope);
	// Only a query the device read whole is a description: a phrase TMDB placed may as well be a
	// name ("dune" is also a keyword), whose every match stays.
	const described = reading.unknownPhrases.length === 0;
	if (topic === undefined && likeItems === undefined) return catalog.search(text, context, scope);

	const lanes: PageLoader<SearchResult>[] = [];
	if (likeItems !== undefined) lanes.push(() => Promise.resolve(success({ items: likeItems })));
	const byName: PageLoader<SearchResult> = (laneContext) =>
		catalog.search(text, laneContext, scope, described ? wellKnownOrNamed(words) : undefined);
	lanes.push(described ? firstPageOnly(byName) : byName);
	if (topic !== undefined) lanes.push((laneContext) => catalog.topic(topic, laneContext));
	return mergedFirstPageOf(
		lanes.map((lane, start) => positionRanked(lane, start, lanes.length)),
		context
	);
}
