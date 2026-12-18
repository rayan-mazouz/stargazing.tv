/**
 * Tests of search as the user means it: a name alone, a description read on the device, a person
 * and a keyword TMDB places, titles like another, the lists interleaved, and failures.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import { date, tmdbId } from '#lib/catalog/fixtures/values.ts';
import type { TitleKind } from '#lib/catalog/ids.ts';
import type { Keyword } from '#lib/catalog/keywords.ts';
import type { Page } from '#lib/catalog/list-cursor.ts';
import type { MovieDetails } from '#lib/catalog/movie-details.ts';
import type { FoundPerson, PersonSummary, SearchResult } from '#lib/catalog/search.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import type { TitleTopic } from '#lib/catalog/topic-lists.ts';
import { failure, success } from '#lib/result.ts';
import { searchTitles, type SearchCatalog } from './search-titles.ts';
import { ConceptIndex } from './understanding/concept-index.ts';
import { CURATED_CONCEPTS } from './understanding/curated-concepts.ts';

const context = { fetch, signal: new AbortController().signal };

const understanding = {
	index: () => Promise.resolve(new ConceptIndex(CURATED_CONCEPTS, [{ id: 13008, name: 'train' }]))
};

function title(kind: TitleKind, id: number, name: string, voteCount?: number): TitleSummary {
	return {
		kind,
		id: tmdbId(id),
		name,
		releaseDate: date('2020-01-01'),
		genreIds: [],
		rating: voteCount === undefined ? undefined : { average: 7, voteCount }
	};
}

function person(id: number, name: string): PersonSummary {
	return { kind: 'person', id: tmdbId(id), name };
}

const inception: MovieDetails = {
	kind: 'movie',
	id: tmdbId(27205),
	name: 'Inception',
	releaseDate: date('2010-07-15'),
	originCountries: [],
	genres: [],
	cast: [],
	crew: [],
	directors: [],
	recommendations: [
		title('movie', 157336, 'Interstellar', 30000),
		title('tv', 66732, 'Stranger Things', 20000)
	],
	adult: false,
	softcore: false,
	isAnime: false
};

/**
 * A catalog answering from `names` (searches by name), `keywords` and `people`, by lowercase query
 * as TMDB matches, recording the topics asked for.
 */
function fakeCatalog(
	names: Readonly<Record<string, readonly SearchResult[]>>,
	keywords: Readonly<Record<string, readonly Keyword[]>> = {},
	people: Readonly<Record<string, readonly FoundPerson[]>> = {}
): { catalog: SearchCatalog; topics: TitleTopic[]; topicTitles: TitleSummary[] } {
	const topics: TitleTopic[] = [];
	const topicTitles = [title('tv', 1, 'Topic one'), title('tv', 2, 'Topic two')];
	const catalog: SearchCatalog = {
		search: (query, _context, _scope, keep) =>
			Promise.resolve(
				success({
					items: (names[query.toLowerCase()] ?? []).filter(
						(result) => keep === undefined || keep(result)
					)
				})
			),
		keywords: (text) => Promise.resolve(success(keywords[text.toLowerCase()] ?? [])),
		people: (query) => Promise.resolve(success(people[query.toLowerCase()] ?? [])),
		topic: (topic) => {
			topics.push(topic);
			return Promise.resolve(success({ items: topicTitles }));
		},
		movie: (id) =>
			Promise.resolve(id === inception.id ? success(inception) : failure({ kind: 'notFound' })),
		series: () => Promise.resolve(failure({ kind: 'notFound' }))
	};
	return { catalog, topics, topicTitles };
}

function names(result: CatalogResult<Page<SearchResult>>): string[] | undefined {
	return result.ok ? result.value.items.map((item) => item.name) : undefined;
}

describe('searchTitles', () => {
	it('searches by name alone what it can’t place', async () => {
		const { catalog, topics } = fakeCatalog({ dune: [title('movie', 438631, 'Dune', 3)] });
		const result = await searchTitles(catalog, understanding, 'Dune', 'all', context);
		expect(names(result)).toEqual(['Dune']);
		expect(topics).toEqual([]);
	});

	it('reads "k drama" as Korean drama series, keeping only well-known name matches', async () => {
		const { catalog, topics } = fakeCatalog({
			'k drama': [
				title('movie', 3, 'Love Like a K-Drama', 4),
				title('tv', 4, 'Known K Drama Story', 900)
			]
		});
		const result = await searchTitles(catalog, understanding, 'k drama', 'all', context);
		expect(names(result)).toEqual(['Known K Drama Story', 'Topic one', 'Topic two']);
		expect(topics).toHaveLength(1);
		expect(topics[0]).toMatchObject({ kinds: ['tv'], originCountries: ['KR'] });
	});

	it('finds the titles of a person TMDB names', async () => {
		const { catalog, topics } = fakeCatalog(
			{
				'tom cruise': [person(500, 'Tom Cruise'), title('movie', 9, 'Tom Cruise: Unauthorized', 2)]
			},
			{},
			{ 'tom cruise': [{ id: tmdbId(500), name: 'Tom Cruise', popularity: 12 }] }
		);
		const result = await searchTitles(catalog, understanding, 'Tom Cruise', 'all', context);
		// The phrase was placed by TMDB, so the name matches all stay.
		expect(names(result)).toEqual([
			'Tom Cruise',
			'Topic one',
			'Tom Cruise: Unauthorized',
			'Topic two'
		]);
		expect(topics[0]).toMatchObject({ people: [500] });
	});

	it('names a well-known person by part of their name, before a lesser-known exact name', async () => {
		const { catalog, topics } = fakeCatalog(
			{},
			{},
			{
				keanu: [
					{ id: tmdbId(6384), name: 'Keanu Reeves', popularity: 7.8 },
					{ id: tmdbId(7), name: 'Keanu', popularity: 0.1 }
				],
				lee: [
					{ id: tmdbId(8), name: 'Lee Someone', popularity: 0.5 },
					{ id: tmdbId(9), name: 'Lee', popularity: 0.2 }
				]
			}
		);
		await searchTitles(catalog, understanding, 'keanu', 'all', context);
		await searchTitles(catalog, understanding, 'lee', 'all', context);
		expect(topics.map((topic) => topic.people)).toEqual([[6384], [9]]);
	});

	it('places a phrase as the keywords named with its words', async () => {
		const { catalog, topics } = fakeCatalog(
			{},
			{
				submarines: [
					{ id: 1, name: 'submarine' },
					{ id: 2, name: 'nuclear submarine' },
					{ id: 3, name: 'submarine crew member rescue' },
					{ id: 4, name: 'sub' }
				]
			}
		);
		await searchTitles(catalog, understanding, 'submarines', 'movies', context);
		expect(topics[0]).toMatchObject({ kinds: ['movie'], keywordGroups: [[1, 2]] });
	});

	it('lists a title and its recommendations for "like", of the kind asked', async () => {
		const { catalog } = fakeCatalog({ inception: [title('movie', 27205, 'Inception', 30000)] });
		const result = await searchTitles(
			catalog,
			understanding,
			'movies like Inception',
			'all',
			context
		);
		expect(names(result)).toEqual(['Inception', 'Interstellar']);
	});

	it('places no phrase TMDB has no keyword of that very name for', async () => {
		const { catalog, topics } = fakeCatalog(
			{ dune: [title('movie', 438631, 'Dune', 3)] },
			{
				dune: [
					{ id: 1, name: 'sand dune' },
					{ id: 2, name: 'dune buggy' }
				]
			}
		);
		expect(names(await searchTitles(catalog, understanding, 'dune', 'all', context))).toEqual([
			'Dune'
		]);
		expect(topics).toEqual([]);
	});

	it('searches by name alone when TMDB can’t place a phrase, and fails only when aborted', async () => {
		const { catalog } = fakeCatalog({ zeppelin: [title('movie', 5, 'Zeppelin', 3)] });
		const failing: SearchCatalog = {
			...catalog,
			keywords: () => Promise.resolve(failure({ kind: 'network' }))
		};
		const result = await searchTitles(failing, understanding, 'zeppelin', 'all', context);
		expect(names(result)).toEqual(['Zeppelin']);
		const aborted: SearchCatalog = {
			...catalog,
			people: () => Promise.resolve(failure({ kind: 'aborted' }))
		};
		expect(await searchTitles(aborted, understanding, 'zeppelin', 'all', context)).toEqual(
			failure({ kind: 'aborted' })
		);
	});

	it('searches by name alone when the understanding can’t load', async () => {
		const { catalog, topics } = fakeCatalog({ 'k drama': [title('tv', 4, 'K Drama Story', 3)] });
		const none = { index: () => Promise.resolve(undefined) };
		const result = await searchTitles(catalog, none, 'k drama', 'all', context);
		expect(names(result)).toEqual(['K Drama Story']);
		expect(topics).toEqual([]);
	});
});
