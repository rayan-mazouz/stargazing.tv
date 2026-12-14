/**
 * Tests of a season's episodes, on the recorded first season of Cyberpunk: Edgerunners and on
 * hand-written seasons with unaired and undated episodes.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { recordedFixture } from './fixtures/recorded-fixtures.ts';
import { rulesOn, tmdbId } from './fixtures/values.ts';
import { season, seasonSchema } from './season.ts';

const fixture = recordedFixture('season-cyberpunk-edgerunners-1');
const seriesId = tmdbId(105248);

function episode(number: number, airDate: string | null): Record<string, unknown> {
	return {
		episode_number: number,
		name: `Episode ${String(number)}`,
		overview: '',
		still_path: null,
		air_date: airDate,
		runtime: null,
		vote_average: 0,
		vote_count: 0
	};
}

function handWritten(
	episodes: Record<string, unknown>[],
	seasonNumber = 2
): v.InferOutput<typeof seasonSchema> {
	return v.parse(seasonSchema, {
		season_number: seasonNumber,
		name: `Season ${String(seasonNumber)}`,
		overview: '',
		poster_path: null,
		episodes
	});
}

describe('season', () => {
	it('maps the recorded season', () => {
		const result = season(
			v.parse(seasonSchema, fixture.body),
			seriesId,
			rulesOn(fixture.recordedOn),
			'browsing'
		);
		if (!result.ok) throw new Error('expected the season');
		expect(result.value).toMatchObject({
			seriesId: 105248,
			seasonNumber: 1,
			name: 'Cyberpunk: Edgerunners',
			posterPath: '/6MMjX9T0L7eoRfZFTnzC6WXYZLK.jpg'
		});
		expect(result.value.episodes.map((entry) => entry.episodeNumber)).toEqual([
			1, 2, 3, 4, 5, 6, 7, 8, 9, 10
		]);
		expect(result.value.episodes[0]).toEqual({
			seriesId: 105248,
			seasonNumber: 1,
			episodeNumber: 1,
			name: 'Let You Down',
			overview:
				'After a night of streaming illegal braindance, David wakes up to reality: a rundown apartment with a broken washing machine and an overworked mother.',
			stillPath: '/egBHU73t79tMg2qrqj3aJof1ibS.jpg',
			airDate: '2022-09-13',
			runtimeMinutes: 26,
			rating: { average: 8.8, voteCount: 216 },
			aired: true,
			browsable: true
		});
	});

	it('keeps only the episodes aired by today, in order', () => {
		const result = season(
			handWritten([
				episode(3, '2026-12-08'),
				episode(2, '2026-12-07'),
				episode(1, '2026-11-30'),
				episode(4, null),
				episode(5, '')
			]),
			seriesId,
			rulesOn('2026-12-07'),
			'browsing'
		);
		expect(result.ok && result.value.episodes.map((entry) => entry.episodeNumber)).toEqual([1, 2]);
	});

	it('keeps the number of its first episode on TMDB, hidden ones included', () => {
		// TMDB lists episode 1 without a date (hidden), and an episode 0.
		const result = season(
			handWritten([episode(0, '2026-11-01'), episode(1, null), episode(2, '2026-11-30')]),
			seriesId,
			rulesOn('2026-12-07'),
			'browsing'
		);
		if (!result.ok) throw new Error('expected the season');
		expect(result.value.episodes.map((entry) => entry.episodeNumber)).toEqual([0, 2]);
		expect(result.value.firstEpisodeNumber).toBe(1);
	});

	it('is notFound when no episode has aired', () => {
		expect(
			season(
				handWritten([episode(1, '2026-12-08'), episode(2, null)]),
				seriesId,
				rulesOn('2026-12-07'),
				'browsing'
			)
		).toEqual({ ok: false, error: { kind: 'notFound' } });
		expect(season(handWritten([]), seriesId, rulesOn('2026-12-07'), 'browsing')).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});
	});

	it('is notFound for the specials while they are hidden', () => {
		const specials = handWritten([episode(1, '2026-11-30')], 0);
		expect(season(specials, seriesId, rulesOn('2026-12-07'), 'browsing').ok).toBe(true);
		expect(
			season(specials, seriesId, rulesOn('2026-12-07', { showSpecials: false }), 'browsing')
		).toEqual({ ok: false, error: { kind: 'notFound' } });
	});

	it("keeps every episode of a room's season, whatever the settings", () => {
		const result = season(
			handWritten([episode(2, null), episode(1, '2026-12-08')], 0),
			seriesId,
			rulesOn('2026-12-07', { showSpecials: false }),
			'room'
		);
		expect(
			result.ok && result.value.episodes.map((entry) => [entry.episodeNumber, entry.airDate])
		).toEqual([
			[1, '2026-12-08'],
			[2, undefined]
		]);
	});

	it("says which of a room's episodes have aired, and which the user browsing sees", () => {
		const episodes = [episode(1, '2026-12-07'), episode(2, '2026-12-08'), episode(3, null)];
		const flags = (seasonNumber: number, showSpecials: boolean) => {
			const result = season(
				handWritten(episodes, seasonNumber),
				seriesId,
				rulesOn('2026-12-07', { showSpecials }),
				'room'
			);
			return result.ok && result.value.episodes.map((entry) => [entry.aired, entry.browsable]);
		};
		// Only the first has aired by 7 December 2026; the specials show only while shown.
		expect(flags(2, false)).toEqual([
			[true, true],
			[false, false],
			[false, false]
		]);
		expect(flags(0, true)).toEqual([
			[true, true],
			[false, false],
			[false, false]
		]);
		expect(flags(0, false)).toEqual([
			[true, false],
			[false, false],
			[false, false]
		]);
	});
});
