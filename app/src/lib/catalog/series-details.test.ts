/**
 * Tests of a series' page, on the recorded Cyberpunk: Edgerunners (an anime whose second season
 * aired in October 2026), and on hand-written variants for the edge cases: specials, unaired and
 * undated seasons, an unaired series.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { recordedFixture } from './fixtures/recorded-fixtures.ts';
import { rulesOn } from './fixtures/values.ts';
import { seriesDetails, seriesDetailsSchema } from './series-details.ts';

const fixture = recordedFixture('series-cyberpunk-edgerunners');
const rules = rulesOn(fixture.recordedOn);
const response = v.parse(seriesDetailsSchema, fixture.body);

function variant(change: Record<string, unknown>): v.InferOutput<typeof seriesDetailsSchema> {
	const body = typeof fixture.body === 'object' && fixture.body !== null ? fixture.body : {};
	return v.parse(seriesDetailsSchema, { ...body, ...change });
}

function season(
	number: number,
	airDate: string | null,
	episodeCount: number
): Record<string, unknown> {
	return {
		air_date: airDate,
		episode_count: episodeCount,
		name: number === 0 ? 'Specials' : `Season ${String(number)}`,
		overview: '',
		poster_path: null,
		season_number: number
	};
}

describe('seriesDetails', () => {
	it('maps the recorded series', () => {
		const result = seriesDetails(response, rules, 'browsing');
		if (!result.ok) throw new Error('expected the series');
		const series = result.value;
		expect(series).toMatchObject({
			kind: 'tv',
			id: 105248,
			name: 'Cyberpunk: Edgerunners',
			originalName: undefined,
			originalLanguage: 'en',
			originCountries: ['JP', 'PL', 'US'],
			tagline: 'New legends. Same Night City.',
			logo: { path: '/sNhrCQwDbvu6hGm8yKNQAh3njKf.png', aspectRatio: 4.066 },
			firstAirDate: '2022-09-13',
			lastAirDate: '2026-10-20',
			status: 'returning',
			episodeRuntimeMinutes: 31,
			contentRating: 'TV-MA',
			rating: { average: 8.5, voteCount: 2186 },
			creators: [
				{ id: 3581622, name: 'Rafał Jaki', profilePath: '/tHZVhOPzQzzX0v5UuxI1X1qhNMa.jpg' },
				{ id: 3581626, name: 'Bartosz Sztybor', profilePath: '/dHgWQMl7DTe26VRXWO5FgZM4bP6.jpg' }
			],
			specials: undefined,
			trailer: { youTubeId: 'JtqIas3bYhg', name: 'Official NSFW Trailer [Subtitled]' },
			isAnime: true
		});
		expect(
			series.seasons.map((entry) => [entry.seasonNumber, entry.airDate, entry.episodeCount])
		).toEqual([
			[1, '2022-09-13', 10],
			[2, '2026-10-20', 10]
		]);
		expect(series.cast).toHaveLength(50);
		expect(series.cast[0]).toEqual({
			id: 1243881,
			name: 'KENN',
			profilePath: '/y7Gtn1PchXJ1MxmUxU9jtt138EO.jpg',
			characters: ['David Martinez (voice)'],
			episodeCount: 10
		});
		expect(series.recommendations).toHaveLength(20);
	});

	it("shows the United States' content rating", () => {
		const result = seriesDetails(response, rules, 'browsing');
		expect(result.ok && result.value.contentRating).toBe('TV-MA');
	});

	it('shows the not-yet-aired season, its episodes counted to the last aired one', () => {
		const result = seriesDetails(response, rulesOn('2026-10-19'), 'browsing');
		if (!result.ok) throw new Error('expected the series');
		expect(result.value.seasons.map((entry) => [entry.seasonNumber, entry.episodeCount])).toEqual([
			[1, 10],
			[2, 9]
		]);
		expect(result.value.lastAirDate).toBeUndefined();
		expect(result.value.episodeRuntimeMinutes).toBeUndefined();
	});

	it('shows the seasons TMDB lists, undated ones included', () => {
		const result = seriesDetails(
			variant({
				seasons: [
					season(0, '2023-01-01', 3),
					season(1, '2022-09-13', 10),
					season(2, '2026-12-25', 8),
					season(3, null, 8)
				],
				last_episode_to_air: null
			}),
			rules,
			'browsing'
		);
		if (!result.ok) throw new Error('expected the series');
		expect(result.value.seasons.map((entry) => [entry.seasonNumber, entry.episodeCount])).toEqual([
			[1, 10],
			[2, 8],
			[3, 8]
		]);
		expect(result.value.specials).toMatchObject({
			seasonNumber: 0,
			name: 'Specials',
			episodeCount: 3
		});
	});

	it('shows every numbered season of a series whose seasons have no dates, like One Piece', () => {
		const result = seriesDetails(
			variant({
				seasons: [
					season(1, '1999-10-20', 61),
					season(2, null, 16),
					season(3, null, 14),
					season(4, null, 39)
				],
				last_episode_to_air: {
					season_number: 4,
					episode_number: 20,
					air_date: '2026-12-13',
					runtime: 24
				}
			}),
			rules,
			'browsing'
		);
		if (!result.ok) throw new Error('expected the series');
		expect(result.value.seasons.map((entry) => [entry.seasonNumber, entry.episodeCount])).toEqual([
			[1, 61],
			[2, 16],
			[3, 14],
			// The season of TMDB's latest episode counts up to its last aired one.
			[4, 19]
		]);
	});

	it('shows the specials TMDB lists, unaired included', () => {
		const result = seriesDetails(
			variant({ seasons: [season(0, '2027-01-01', 1), season(1, '2022-09-13', 10)] }),
			rules,
			'browsing'
		);
		expect(result.ok && result.value.specials?.episodeCount).toBe(1);
	});

	it("counts the current season's episodes up to the latest aired one", () => {
		const result = seriesDetails(
			variant({
				seasons: [season(1, '2026-11-20', 12)],
				last_episode_to_air: {
					season_number: 1,
					episode_number: 3,
					air_date: '2026-12-04',
					runtime: 24
				}
			}),
			rules,
			'browsing'
		);
		expect(result.ok && result.value.seasons[0]?.episodeCount).toBe(3);
	});

	it("counts the current season's episodes up to the one before TMDB's latest when it is after today", () => {
		const result = seriesDetails(
			variant({
				seasons: [season(1, '2022-09-13', 10), season(2, '2026-11-20', 12)],
				last_episode_to_air: {
					season_number: 2,
					episode_number: 4,
					air_date: '2026-12-08',
					runtime: 24
				}
			}),
			rules,
			'browsing'
		);
		if (!result.ok) throw new Error('expected the series');
		expect(result.value.seasons.map((entry) => [entry.seasonNumber, entry.episodeCount])).toEqual([
			[1, 10],
			[2, 3]
		]);
	});

	it("hides the season whose first episode is TMDB's latest and is after today", () => {
		const latest = {
			season_number: 2,
			episode_number: 1,
			air_date: '2026-12-08',
			runtime: 24
		};
		const seasons = [season(1, '2022-09-13', 10), season(2, '2026-12-07', 12)];
		const browsing = seriesDetails(
			variant({ seasons, last_episode_to_air: latest }),
			rules,
			'browsing'
		);
		const room = seriesDetails(variant({ seasons, last_episode_to_air: latest }), rules, 'room');
		expect(browsing.ok && browsing.value.seasons.map((entry) => entry.seasonNumber)).toEqual([1]);
		expect(
			room.ok &&
				room.value.seasons.map((entry) => [entry.seasonNumber, entry.episodeCount, entry.browsable])
		).toEqual([
			[1, 10, true],
			[2, 12, false]
		]);
	});

	it("shows the season whose aired episode 0 is TMDB's latest, counting no numbered episode", () => {
		const result = seriesDetails(
			variant({
				seasons: [season(1, '2022-09-13', 10), season(2, '2026-12-01', 13)],
				last_episode_to_air: {
					season_number: 2,
					episode_number: 0,
					air_date: '2026-12-01',
					runtime: 24
				}
			}),
			rules,
			'browsing'
		);
		expect(
			result.ok && result.value.seasons.map((entry) => [entry.seasonNumber, entry.episodeCount])
		).toEqual([
			[1, 10],
			[2, 0]
		]);
	});

	it("hides the season whose episode 0 is TMDB's latest and is after today", () => {
		const seasons = [season(1, '2022-09-13', 10), season(2, '2026-12-07', 13)];
		const latest = {
			season_number: 2,
			episode_number: 0,
			air_date: '2026-12-08',
			runtime: 24
		};
		const browsing = seriesDetails(
			variant({ seasons, last_episode_to_air: latest }),
			rules,
			'browsing'
		);
		const room = seriesDetails(variant({ seasons, last_episode_to_air: latest }), rules, 'room');
		expect(browsing.ok && browsing.value.seasons.map((entry) => entry.seasonNumber)).toEqual([1]);
		expect(
			room.ok &&
				room.value.seasons.map((entry) => [entry.seasonNumber, entry.episodeCount, entry.browsable])
		).toEqual([
			[1, 10, true],
			[2, 13, false]
		]);
	});

	it("hides the season whose episode 1, TMDB's latest, is after today, even after an aired episode 0", () => {
		const result = seriesDetails(
			variant({
				seasons: [season(1, '2022-09-13', 10), season(2, '2026-12-01', 13)],
				last_episode_to_air: {
					season_number: 2,
					episode_number: 1,
					air_date: '2026-12-08',
					runtime: 24
				}
			}),
			rules,
			'browsing'
		);
		expect(result.ok && result.value.seasons.map((entry) => entry.seasonNumber)).toEqual([1]);
	});

	it("shows only TMDB's statuses it knows", () => {
		const planned = seriesDetails(variant({ status: 'Planned' }), rules, 'browsing');
		const odd = seriesDetails(variant({ status: 'constructor' }), rules, 'browsing');
		expect(planned.ok && planned.value.status).toBeUndefined();
		expect(odd.ok && odd.value.status).toBeUndefined();
	});

	it.each([
		['whose first episode has not aired', { first_air_date: '2026-12-08' }],
		['without a first air date', { first_air_date: null }],
		['for adults', { adult: true }]
	])('is notFound for a series %s', (_case, change) => {
		expect(seriesDetails(variant(change), rules, 'browsing')).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});
	});

	it("tells whether a room's series shows to the user browsing on their own", () => {
		const hidden = rulesOn(fixture.recordedOn, { showSoftcore: false });
		const softcore = variant({ softcore: true });
		expect(seriesDetails(softcore, rules, 'room')).toMatchObject({ value: { browsable: true } });
		expect(seriesDetails(softcore, hidden, 'room')).toMatchObject({ value: { browsable: false } });
	});

	it('is notFound for a softcore series while softcore titles are hidden', () => {
		const hidden = rulesOn(fixture.recordedOn, { showSoftcore: false });
		expect(seriesDetails(variant({ softcore: true }), hidden, 'browsing').ok).toBe(false);
		expect(seriesDetails(variant({ softcore: true }), rules, 'browsing').ok).toBe(true);
	});

	it('leaves the specials out while they are hidden', () => {
		const result = seriesDetails(
			variant({ seasons: [season(0, '2023-01-01', 3), season(1, '2022-09-13', 10)] }),
			rulesOn(fixture.recordedOn, { showSpecials: false }),
			'browsing'
		);
		expect(result.ok && result.value.specials).toBeUndefined();
	});

	it("tells which of a room's seasons show to the user browsing on their own", () => {
		const result = seriesDetails(
			variant({
				seasons: [season(1, '2022-09-13', 10), season(2, '2027-01-01', 8)],
				last_episode_to_air: {
					season_number: 2,
					episode_number: 1,
					air_date: '2027-01-01',
					runtime: 24
				}
			}),
			rules,
			'room'
		);
		expect(result.ok && result.value.seasons.map((entry) => entry.browsable)).toEqual([
			true,
			false
		]);
	});

	it("shows a room's series whole, whatever its dates, flags and settings", () => {
		const result = seriesDetails(
			variant({
				adult: true,
				first_air_date: '2027-01-01',
				seasons: [season(0, '2027-03-01', 2), season(1, '2027-01-01', 10), season(2, null, 8)],
				last_episode_to_air: null
			}),
			rulesOn(fixture.recordedOn, { showSpecials: false }),
			'room'
		);
		if (!result.ok) throw new Error('expected the series');
		expect(result.value.firstAirDate).toBe('2027-01-01');
		expect([result.value.browsable, result.value.adult]).toEqual([false, true]);
		expect(
			result.value.seasons.map((entry) => [entry.seasonNumber, entry.airDate, entry.browsable])
		).toEqual([
			[1, '2027-01-01', true],
			[2, undefined, true]
		]);
		expect(result.value.specials?.seasonNumber).toBe(0);
	});
});
