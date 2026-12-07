/**
 * Tests of the list requests: trending series, and discover with every filter and sort.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { date, genreId, region } from './fixtures/values.ts';
import { discoverRequest, trendingSeriesRequest } from './title-lists.ts';

const content = { today: date('2026-12-07'), region: region('FR'), includeAdult: false };

describe('trendingSeriesRequest', () => {
	it("asks for the week's trending series", () => {
		expect(trendingSeriesRequest(3)).toEqual({
			path: '/trending/tv/week',
			parameters: { page: '3' }
		});
	});
});

describe('discoverRequest', () => {
	it("asks for movies by popularity with a public release in the user's region by today", () => {
		expect(discoverRequest({ kind: 'movie', sort: 'popularity' }, content, 1)).toEqual({
			path: '/discover/movie',
			parameters: {
				include_adult: 'false',
				include_video: 'false',
				sort_by: 'popularity.desc',
				region: 'FR',
				// Limited and wide theatrical, digital, physical, TV: not a premiere (1).
				with_release_type: '2|3|4|5|6',
				'release_date.lte': '2026-12-07',
				page: '1'
			}
		});
	});

	it('filters movies by the year of their first release', () => {
		expect(
			discoverRequest({ kind: 'movie', year: 1999, sort: 'releaseDate' }, content, 1).parameters
		).toMatchObject({
			primary_release_year: '1999',
			sort_by: 'primary_release_date.desc',
			region: 'FR'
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

	it('includes adult titles when asked to', () => {
		expect(
			discoverRequest({ kind: 'movie', sort: 'popularity' }, { ...content, includeAdult: true }, 1)
				.parameters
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
