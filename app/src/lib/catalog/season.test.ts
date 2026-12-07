/**
 * Tests of a season's episodes, on the recorded first season of Cyberpunk: Edgerunners and on
 * hand-written seasons with unaired and undated episodes.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { recordedFixture } from './fixtures/recorded-fixtures.ts';
import { date, tmdbId } from './fixtures/values.ts';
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

function handWritten(episodes: Record<string, unknown>[]): v.InferOutput<typeof seasonSchema> {
	return v.parse(seasonSchema, {
		season_number: 2,
		name: 'Season 2',
		overview: '',
		poster_path: null,
		episodes
	});
}

describe('season', () => {
	it('maps the recorded season', () => {
		const result = season(v.parse(seasonSchema, fixture.body), seriesId, fixture.recordedOn);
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
			rating: { average: 8.8, voteCount: 216 }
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
			date('2026-12-07')
		);
		expect(result.ok && result.value.episodes.map((entry) => entry.episodeNumber)).toEqual([1, 2]);
	});

	it('is notFound when no episode has aired', () => {
		expect(
			season(
				handWritten([episode(1, '2026-12-08'), episode(2, null)]),
				seriesId,
				date('2026-12-07')
			)
		).toEqual({ ok: false, error: { kind: 'notFound' } });
		expect(season(handWritten([]), seriesId, date('2026-12-07'))).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});
	});
});
