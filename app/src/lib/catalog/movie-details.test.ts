/**
 * Tests of a movie's page, on the recorded Spirited Away (an anime movie with releases in many
 * countries), and on hand-written variants of it for the edge cases: not released, a status
 * other than `Released`, no dates, a collection, missing appended parts.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { recordedFixture } from './fixtures/recorded-fixtures.ts';
import { region, rulesOn } from './fixtures/values.ts';
import { movieDetails, movieDetailsSchema } from './movie-details.ts';

const fixture = recordedFixture('movie-spirited-away');
const rules = rulesOn(fixture.recordedOn);
const response = v.parse(movieDetailsSchema, fixture.body);

/** The recorded response, with some of its fields replaced. */
function variant(change: Record<string, unknown>): v.InferOutput<typeof movieDetailsSchema> {
	const body = typeof fixture.body === 'object' && fixture.body !== null ? fixture.body : {};
	return v.parse(movieDetailsSchema, { ...body, ...change });
}

describe('movieDetails', () => {
	it('maps the recorded movie for a user in the United States', () => {
		const result = movieDetails(response, region('US'), rules, 'browsing');
		if (!result.ok) throw new Error('expected the movie');
		const movie = result.value;
		expect(movie).toMatchObject({
			kind: 'movie',
			id: 129,
			name: 'Spirited Away',
			originalName: '千と千尋の神隠し',
			tagline: 'Prepare to be spirited away.',
			posterPath: '/jUo8cNmU400WtZiJss45HNXlQ2e.jpg',
			backdropPath: '/mSDsSDwaP3E7dEfUPWy4J0djt4O.jpg',
			logoPath: '/hkUi1Z15Ymj9GNamWQkzUhehLuy.png',
			releaseDate: '2002-09-20',
			runtimeMinutes: 125,
			contentRating: 'PG',
			rating: { average: 8.537, voteCount: 19357 },
			directors: [{ id: 608, name: 'Hayao Miyazaki' }],
			collection: undefined,
			imdbLink: { site: 'imdb', url: 'https://www.imdb.com/title/tt0245429/' },
			trailer: { youTubeId: 'GAp2_0JJskk', name: 'Official Trailer [Subtitled]' },
			isAnime: true
		});
		expect(movie.genres.map((genre) => genre.name)).toEqual([
			'Animation',
			'Family',
			'Fantasy',
			'Adventure'
		]);
		expect(movie.cast).toHaveLength(48);
		expect(movie.cast[0]).toMatchObject({
			id: 19587,
			name: 'Rumi Hiiragi',
			characters: ['Chihiro (voice)']
		});
		expect(movie.crew.map((member) => [member.id, member.jobs])).toEqual([
			[608, ['Director', 'Screenplay']],
			[636, ['Original Music Composer']],
			[19596, ['Director of Photography']],
			[1697, ['Editor']],
			[1417, ['Producer']]
		]);
		expect(movie.recommendations).toHaveLength(20);
	});

	it("uses the region's release date and rating", () => {
		const result = movieDetails(response, region('FR'), rules, 'browsing');
		expect(result.ok && [result.value.releaseDate, result.value.contentRating]).toEqual([
			'2002-04-10',
			'TP'
		]);
	});

	it("falls back to TMDB's own date, and the United States' rating, elsewhere", () => {
		const result = movieDetails(response, region('AQ'), rules, 'browsing');
		expect(result.ok && [result.value.releaseDate, result.value.contentRating]).toEqual([
			'2001-07-20',
			'PG'
		]);
	});

	it('drops the recommendations that are not out yet', () => {
		const result = movieDetails(response, region('US'), rulesOn('2026-11-24'), 'browsing');
		expect(result.ok && result.value.recommendations.map((title) => title.id)).not.toContain(
			1538497
		);
		expect(result.ok && result.value.recommendations).toHaveLength(19);
	});

	it.each([
		['before its release in the region', {}, rulesOn('2002-09-19')],
		['in post-production', { status: 'Post Production' }, rules],
		['without any date', { release_date: '', release_dates: { results: [] } }, rules],
		['for adults, by default', { adult: true }, rules],
		[
			'when softcore, with softcore titles hidden',
			{ softcore: true },
			rulesOn(fixture.recordedOn, { showSoftcore: false })
		]
	])('is notFound %s', (_case, change, caseRules) => {
		expect(movieDetails(variant(change), region('US'), caseRules, 'browsing')).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});
	});

	it('shows adult and softcore titles when the filters allow them', () => {
		const flagged = variant({ adult: true, softcore: true });
		expect(movieDetails(flagged, region('US'), rules, 'browsing').ok).toBe(false);
		const shown = rulesOn(fixture.recordedOn, { showAdult: true });
		expect(movieDetails(flagged, region('US'), shown, 'browsing').ok).toBe(true);
	});

	it("shows a room's movie whatever its date and flags", () => {
		const unreleased = variant({
			status: 'Post Production',
			adult: true,
			release_dates: { results: [] }
		});
		const result = movieDetails(unreleased, region('US'), rulesOn('2000-01-01'), 'room');
		expect(result.ok && [result.value.name, result.value.releaseDate]).toEqual([
			'Spirited Away',
			'2001-07-20'
		]);
	});

	it('maps a collection, and reads missing appended parts as empty', () => {
		const result = movieDetails(
			variant({
				belongs_to_collection: {
					id: 10,
					name: 'Star Wars Collection',
					poster_path: '/r8Ph5MYXL04Qzu4QBbq2KjqwtkQ.jpg',
					backdrop_path: null
				},
				credits: undefined,
				videos: undefined,
				images: undefined,
				keywords: undefined,
				recommendations: undefined,
				external_ids: undefined,
				runtime: 0
			}),
			region('US'),
			rules,
			'browsing'
		);
		expect(result.ok && result.value).toMatchObject({
			collection: {
				id: 10,
				name: 'Star Wars Collection',
				posterPath: '/r8Ph5MYXL04Qzu4QBbq2KjqwtkQ.jpg',
				backdropPath: undefined
			},
			cast: [],
			crew: [],
			directors: [],
			recommendations: [],
			trailer: undefined,
			logoPath: undefined,
			imdbLink: undefined,
			runtimeMinutes: undefined,
			isAnime: false
		});
	});

	it('refuses a response without an id or a title', () => {
		expect(v.is(movieDetailsSchema, { title: 'Spirited Away' })).toBe(false);
		expect(v.is(movieDetailsSchema, { id: 129, title: '' })).toBe(false);
	});
});
