/**
 * Tests of the All page's genres: the list it offers from TMDB's recorded genre lists, and the
 * genre each one filters movies and series by.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { allGenres, matchingGenre } from './all-genres.ts';
import { recordedFixture } from './fixtures/recorded-fixtures.ts';
import { genreId } from './fixtures/values.ts';
import { genreListSchema } from './genres.ts';

const movieGenres = v.parse(genreListSchema, recordedFixture('genres-movie').body).genres;
const seriesGenres = v.parse(genreListSchema, recordedFixture('genres-tv').body).genres;

describe('allGenres', () => {
	it('offers every movie genre and the series genres no movie genre stands for, by name', () => {
		expect(allGenres(movieGenres, seriesGenres).map((genre) => genre.name)).toEqual([
			'Action',
			'Adventure',
			'Animation',
			'Comedy',
			'Crime',
			'Documentary',
			'Drama',
			'Family',
			'Fantasy',
			'History',
			'Horror',
			'Kids',
			'Music',
			'Mystery',
			'News',
			'Reality',
			'Romance',
			'Science Fiction',
			'Soap',
			'Talk',
			'Thriller',
			'TV Movie',
			'War',
			'Western'
		]);
	});
});

describe('matchingGenre', () => {
	it('filters both lists by a genre they share', () => {
		expect(matchingGenre(genreId(18), movieGenres)).toBe(18);
		expect(matchingGenre(genreId(18), seriesGenres)).toBe(18);
	});

	it("filters series by a movie genre's series pair", () => {
		expect(matchingGenre(genreId(28), movieGenres)).toBe(28);
		expect(matchingGenre(genreId(28), seriesGenres)).toBe(10759);
		expect(matchingGenre(genreId(14), seriesGenres)).toBe(10765);
		expect(matchingGenre(genreId(10752), seriesGenres)).toBe(10768);
	});

	it('leaves out the list that has neither the genre nor its pair', () => {
		expect(matchingGenre(genreId(27), seriesGenres)).toBeUndefined();
		expect(matchingGenre(genreId(10764), movieGenres)).toBeUndefined();
		expect(matchingGenre(genreId(10764), seriesGenres)).toBe(10764);
	});
});
