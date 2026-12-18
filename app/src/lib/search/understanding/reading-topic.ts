/**
 * The topic a query's titles are about (see `topic-lists`): what the device understood of it (see
 * `query-reading`) and what TMDB told of the phrases it couldn't place (people, keywords). A query
 * with a phrase nobody could place has no topic: it is more likely a title's name than a
 * description, and its title matches suffice.
 * @module
 */

import type { TitleKind, TmdbId } from '#lib/catalog/ids.ts';
import type { SearchScope } from '#lib/catalog/search.ts';
import type { TitleTopic, TopicGenre } from '#lib/catalog/topic-lists.ts';
import type { QueryReading } from './query-reading.ts';

/** What TMDB told of a phrase the device couldn't place. */
export type PlacedPhrase =
	| { readonly kind: 'person'; readonly id: TmdbId }
	| { readonly kind: 'keywords'; readonly ids: readonly number[] }
	| { readonly kind: 'unknown' };

const BOTH_KINDS: readonly TitleKind[] = ['movie', 'tv'];

/**
 * The kinds of title listed: the scope's, else those the query names ("movies"), else those its
 * concepts name ("k drama": series), else both.
 */
function topicKindsOf(reading: QueryReading, scope: SearchScope): readonly TitleKind[] {
	switch (scope) {
		case 'movies':
			return ['movie'];
		case 'series':
			return ['tv'];
		case 'all':
		case 'anime': {
			if (reading.kinds.length > 0) return reading.kinds;
			const implied = new Set<TitleKind>();
			for (const concept of reading.concepts) {
				if (concept.impliedKind !== undefined) implied.add(concept.impliedKind);
			}
			return implied.size > 0 ? [...implied] : BOTH_KINDS;
		}
		default: {
			const unknownScope: never = scope;
			return unknownScope;
		}
	}
}

/**
 * Whether `reading` and `placed` understand anything that narrows a list. A kind or an order alone
 * doesn't beside a "like" title, which they only shape ("movies like Inception" lists no popular
 * movies besides).
 */
function narrowsAnything(reading: QueryReading, placed: readonly PlacedPhrase[]): boolean {
	const shaped = reading.kinds.length > 0 || reading.sort !== undefined;
	return (
		(shaped && reading.likeTitle === undefined) ||
		reading.released !== undefined ||
		reading.concepts.length > 0 ||
		placed.some((phrase) => phrase.kind !== 'unknown')
	);
}

/**
 * The topic of a query among `scope`, from its reading and its phrases as TMDB placed them (in the
 * order of `reading.unknownPhrases`); `undefined` when a phrase is unplaced or nothing narrows the
 * list.
 */
export function readingTopic(
	reading: QueryReading,
	placed: readonly PlacedPhrase[],
	scope: SearchScope
): TitleTopic | undefined {
	if (placed.some((phrase) => phrase.kind === 'unknown')) return undefined;
	if (!narrowsAnything(reading, placed)) return undefined;
	const genres = new Set<TopicGenre>();
	const keywordGroups: (readonly number[])[] = [];
	const originCountries = new Set<string>();
	const originalLanguages = new Set<string>();
	const people: TmdbId[] = [];
	let anime = scope === 'anime';
	for (const concept of reading.concepts) {
		for (const genre of concept.genres ?? []) genres.add(genre);
		if (concept.keywords !== undefined) keywordGroups.push(concept.keywords);
		for (const code of concept.originCountries ?? []) originCountries.add(code);
		for (const code of concept.originalLanguages ?? []) originalLanguages.add(code);
		anime ||= concept.anime === true;
	}
	for (const phrase of placed) {
		if (phrase.kind === 'person') people.push(phrase.id);
		if (phrase.kind === 'keywords') keywordGroups.push(phrase.ids);
	}
	return {
		kinds: topicKindsOf(reading, scope),
		anime,
		genres: [...genres],
		keywordGroups,
		originCountries: [...originCountries],
		originalLanguages: [...originalLanguages],
		people,
		released: reading.released,
		sort: reading.sort ?? 'popularity'
	};
}
