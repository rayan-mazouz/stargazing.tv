/**
 * Tests of list items: their schemas, and the rules that drop unaired, undated and adult titles.
 * Hand-written items cover the edge cases.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { rulesOn } from './fixtures/values.ts';
import { movieItemSchema, movieSummary, seriesItemSchema, seriesSummary } from './title-summary.ts';

const rules = rulesOn('2026-12-07');

const movie = {
	adult: false,
	backdrop_path: '/avjG5EPgWXyLvsUId6hEn0iqT4A.jpg',
	genre_ids: [18, 878],
	id: 2103,
	title: 'Solaris',
	overview:
		'A troubled psychologist is sent to investigate the crew of an isolated research station.',
	poster_path: '/drdrB1hEZmzFlK1xtW5HMxK3LUJ.jpg',
	release_date: '2002-11-27',
	vote_average: 5.959,
	vote_count: 1568,
	media_type: 'movie'
};

describe('movieSummary', () => {
	it('maps a released movie', () => {
		expect(movieSummary(v.parse(movieItemSchema, movie), rules)).toEqual({
			kind: 'movie',
			id: 2103,
			name: 'Solaris',
			overview:
				'A troubled psychologist is sent to investigate the crew of an isolated research station.',
			posterPath: '/drdrB1hEZmzFlK1xtW5HMxK3LUJ.jpg',
			backdropPath: '/avjG5EPgWXyLvsUId6hEn0iqT4A.jpg',
			releaseDate: '2002-11-27',
			rating: { average: 5.959, voteCount: 1568 },
			genreIds: [18, 878]
		});
	});

	it('maps a movie without images, overview or votes', () => {
		const bare = v.parse(movieItemSchema, {
			...movie,
			poster_path: null,
			backdrop_path: null,
			overview: '',
			vote_average: 0,
			vote_count: 0,
			genre_ids: undefined
		});
		expect(movieSummary(bare, rules)).toEqual({
			kind: 'movie',
			id: 2103,
			name: 'Solaris',
			releaseDate: '2002-11-27',
			genreIds: []
		});
	});

	it.each([
		['released tomorrow', { release_date: '2026-12-08' }],
		['without a release date', { release_date: '' }],
		['with a null release date', { release_date: null }],
		['for adults', { adult: true }]
	])('drops a movie %s', (_case, change) => {
		expect(movieSummary(v.parse(movieItemSchema, { ...movie, ...change }), rules)).toBeUndefined();
	});

	it('keeps adult and softcore movies as the filters say', () => {
		const adult = v.parse(movieItemSchema, { ...movie, adult: true });
		const softcore = v.parse(movieItemSchema, { ...movie, softcore: true });
		expect(movieSummary(adult, rulesOn('2026-12-07', { showAdult: true }))?.id).toBe(2103);
		expect(movieSummary(softcore, rules)?.id).toBe(2103);
		expect(movieSummary(softcore, rulesOn('2026-12-07', { showSoftcore: false }))).toBeUndefined();
	});

	it.each([
		['without an id', { id: undefined }],
		['with an id of 0', { id: 0 }],
		['without a title', { title: '' }]
	])('refuses a movie %s', (_case, change) => {
		expect(v.is(movieItemSchema, { ...movie, ...change })).toBe(false);
	});
});

const series = {
	id: 1399,
	name: 'Game of Thrones',
	first_air_date: '2011-04-17',
	poster_path: '/1XS1oqL89opfnbLl8WnZY1O1uJx.jpg',
	genre_ids: [10765],
	vote_average: 8.4,
	vote_count: 25000
};

describe('seriesSummary', () => {
	it('maps an aired series, with its first air date as its date', () => {
		expect(seriesSummary(v.parse(seriesItemSchema, series), rules)).toEqual({
			kind: 'tv',
			id: 1399,
			name: 'Game of Thrones',
			posterPath: '/1XS1oqL89opfnbLl8WnZY1O1uJx.jpg',
			releaseDate: '2011-04-17',
			rating: { average: 8.4, voteCount: 25000 },
			genreIds: [10765]
		});
	});

	it.each([
		['whose first episode airs tomorrow', { first_air_date: '2026-12-08' }],
		['without a first air date', { first_air_date: '' }],
		['for adults', { adult: true }],
		['softcore, with softcore titles hidden', { softcore: true }]
	])('drops a series %s', (_case, change) => {
		expect(
			seriesSummary(
				v.parse(seriesItemSchema, { ...series, ...change }),
				rulesOn('2026-12-07', { showSoftcore: false })
			)
		).toBeUndefined();
	});
});
