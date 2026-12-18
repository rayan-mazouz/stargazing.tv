/**
 * The search page's sections: its results split by category (movies, series, anime, people),
 * each section keeping the results' order, and the sections in the order their first result
 * comes, so the category of the best match leads. Search results carry no keywords, which the
 * Anime section's rule uses (see `anime.ts`): among results, an anime is a Japanese animated title.
 * @module
 */

import { ANIMATION_GENRE_ID } from '#lib/catalog/anime.ts';
import type { PersonSummary, SearchResult } from '#lib/catalog/search.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';

/** The categories a title among the results goes into. */
export type TitleCategory = 'movies' | 'series' | 'anime';

/** A section of the search page: titles of one category, or people. */
export type SearchSection =
	| { readonly category: TitleCategory; readonly titles: readonly TitleSummary[] }
	| { readonly category: 'people'; readonly people: readonly PersonSummary[] };

/** The language of the animated titles counted as anime among results (ISO 639-1). */
export const ANIME_LANGUAGE = 'ja';

/** The category `title` goes into: anime first, whether a movie or a series. */
export function titleCategory(title: TitleSummary): TitleCategory {
	if (title.genreIds.includes(ANIMATION_GENRE_ID) && title.originalLanguage === ANIME_LANGUAGE) {
		return 'anime';
	}
	return title.kind === 'movie' ? 'movies' : 'series';
}

/** `results` split into sections (see the module's comment). */
export function searchSections(results: readonly SearchResult[]): readonly SearchSection[] {
	const titles = new Map<TitleCategory, TitleSummary[]>();
	const people: PersonSummary[] = [];
	const order: (TitleCategory | 'people')[] = [];
	for (const result of results) {
		if (result.kind === 'person') {
			if (people.length === 0) order.push('people');
			people.push(result);
			continue;
		}
		const category = titleCategory(result);
		const list = titles.get(category);
		if (list === undefined) {
			titles.set(category, [result]);
			order.push(category);
		} else {
			list.push(result);
		}
	}
	return order.map((category) =>
		category === 'people' ? { category, people } : { category, titles: titles.get(category) ?? [] }
	);
}
