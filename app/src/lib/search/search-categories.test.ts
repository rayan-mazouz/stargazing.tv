/**
 * Tests of the search page's sections: each result's category, the results' order kept in each
 * section, and the sections in the order of their first result.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { date, genreId, tmdbId } from '#lib/catalog/fixtures/values.ts';
import type { PersonSummary } from '#lib/catalog/search.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import { searchSections, titleCategory } from './search-categories.ts';

function title(
	kind: 'movie' | 'tv',
	id: number,
	genres: readonly number[] = [18],
	originalLanguage?: string
): TitleSummary {
	return {
		kind,
		id: tmdbId(id),
		name: `Title ${String(id)}`,
		releaseDate: date('2020-01-01'),
		genreIds: genres.map(genreId),
		originalLanguage
	};
}

function person(id: number): PersonSummary {
	return { kind: 'person', id: tmdbId(id), name: `Person ${String(id)}` };
}

describe('titleCategory', () => {
	it('puts Japanese animated movies and series in anime, whatever their kind', () => {
		expect(titleCategory(title('tv', 1, [16, 10759], 'ja'))).toBe('anime');
		expect(titleCategory(title('movie', 2, [16], 'ja'))).toBe('anime');
	});

	it('keeps other animated titles, and live-action Japanese ones, with their kind', () => {
		expect(titleCategory(title('movie', 3, [16], 'en'))).toBe('movies');
		expect(titleCategory(title('tv', 4, [16]))).toBe('series');
		expect(titleCategory(title('movie', 5, [18], 'ja'))).toBe('movies');
		expect(titleCategory(title('tv', 6, [18], 'ja'))).toBe('series');
	});
});

describe('searchSections', () => {
	it('splits the results by category, in the order their first result comes', () => {
		const sections = searchSections([
			person(10),
			title('movie', 1),
			title('tv', 2, [16], 'ja'),
			title('movie', 3),
			person(11),
			title('tv', 4)
		]);
		expect(sections.map((section) => section.category)).toEqual([
			'people',
			'movies',
			'anime',
			'series'
		]);
		expect(
			sections.map((section) =>
				section.category === 'people'
					? section.people.map((found) => found.id)
					: section.titles.map((found) => found.id)
			)
		).toEqual([[10, 11], [1, 3], [2], [4]]);
	});

	it('has no section for a category without results, and none without results', () => {
		expect(searchSections([title('tv', 1)]).map((section) => section.category)).toEqual(['series']);
		expect(searchSections([])).toEqual([]);
	});
});
