/**
 * Tests of the list requests (trending, and discover with every filter and sort) and of the rank
 * of a title in a discover list.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { date, genreId, tmdbId } from './fixtures/values.ts';
import { discoverRank, discoverRequest, trendingRequest } from './title-lists.ts';
import type { TitleSummary } from './title-summary.ts';

const content = { today: date('2026-12-07'), includeAdult: false };

describe('trendingRequest', () => {
	it("asks for the week's trending titles", () => {
		expect(trendingRequest('tv', 3)).toEqual({
			path: '/trending/tv/week',
			parameters: { page: '3' }
		});
	});
});

describe('discoverRequest', () => {
	it('asks for released movies by popularity', () => {
		expect(discoverRequest({ kind: 'movie', sort: 'popularity' }, content, 1)).toEqual({
			path: '/discover/movie',
			parameters: {
				include_adult: 'false',
				include_video: 'false',
				sort_by: 'popularity.desc',
				'primary_release_date.lte': '2026-12-07',
				page: '1'
			}
		});
	});

	it('filters series by genre, year and minimum rating, sorted by first air date', () => {
		expect(
			discoverRequest(
				{ kind: 'tv', genre: genreId(18), year: 2024, minimumRating: 7.5, sort: 'releaseDate' },
				content,
				2
			)
		).toEqual({
			path: '/discover/tv',
			parameters: {
				include_adult: 'false',
				include_null_first_air_dates: 'false',
				sort_by: 'first_air_date.desc',
				'first_air_date.lte': '2026-12-07',
				first_air_date_year: '2024',
				with_genres: '18',
				'vote_average.gte': '7.5',
				'vote_count.gte': '100',
				page: '2'
			}
		});
	});

	it('asks for anime of a genre, by rating', () => {
		expect(
			discoverRequest(
				{ kind: 'movie', anime: true, genre: genreId(14), sort: 'rating' },
				content,
				1
			).parameters
		).toMatchObject({
			with_genres: '16,14',
			with_keywords: '210024',
			sort_by: 'vote_average.desc',
			'vote_count.gte': '100'
		});
	});

	it('asks for anime of an anime genre, with both keywords', () => {
		expect(
			discoverRequest(
				{ kind: 'tv', anime: true, animeGenre: 'isekai', sort: 'popularity' },
				content,
				1
			).parameters
		).toMatchObject({ with_genres: '16', with_keywords: '210024,237451' });
	});

	it('includes adult titles when asked to', () => {
		expect(
			discoverRequest(
				{ kind: 'movie', sort: 'popularity' },
				{ today: date('2026-12-07'), includeAdult: true },
				1
			).parameters
		).toMatchObject({ include_adult: 'true' });
	});

	it('names the Animation genre once for anime filtered by Animation', () => {
		expect(
			discoverRequest(
				{ kind: 'tv', anime: true, genre: genreId(16), sort: 'popularity' },
				content,
				1
			).parameters
		).toMatchObject({ with_genres: '16' });
	});
});

describe('discoverRank', () => {
	const title: TitleSummary = {
		kind: 'movie',
		id: tmdbId(129),
		name: 'Spirited Away',
		releaseDate: date('2001-07-20'),
		genreIds: []
	};

	it('ranks a title by its popularity, its average rating or its release date', () => {
		const fields = { popularity: 31.5, vote_average: 8.5 };
		expect(discoverRank('popularity', fields, title)).toBe(31.5);
		expect(discoverRank('rating', fields, title)).toBe(8.5);
		// 2001-07-20 at midnight UTC.
		expect(discoverRank('releaseDate', fields, title)).toBe(995_587_200_000);
	});

	it('ranks a title missing the value last', () => {
		expect(discoverRank('popularity', {}, title)).toBe(0);
		expect(discoverRank('rating', {}, title)).toBe(0);
	});
});
