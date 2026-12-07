/**
 * Tests of what "continue watching" offers and of the history of watched titles.
 * @module
 */

import { describe, expect, it } from 'vitest';
import {
	continueWatching,
	latestByTitle,
	MAXIMUM_CONTINUE_WATCHING,
	watchedTitles
} from './continue-watching.ts';
import { episode, movie, progress, title } from './fixtures/entries.ts';

function picks(...entries: Parameters<typeof latestByTitle>[0][]) {
	return continueWatching(latestByTitle(entries.flatMap((each) => [...each])));
}

describe('continueWatching', () => {
	it('offers a started movie, and leaves out one not started or watched', () => {
		const started = progress(movie(1), { position: 600 });
		expect(picks([started])).toEqual([{ kind: 'movie', id: title('movie', 1).id, entry: started }]);
		expect(picks([progress(movie(2), { position: 5 })])).toEqual([]);
		expect(picks([progress(movie(3), { position: 2900, watched: true })])).toEqual([]);
	});

	it('resumes the latest episode of a series when it is started', () => {
		const watched = progress(episode(9, 1, 1), {
			watched: true,
			position: 2900,
			changedAt: '2026-12-06T20:00:00.000Z'
		});
		const started = progress(episode(9, 1, 2), {
			position: 700,
			changedAt: '2026-12-06T21:00:00.000Z'
		});
		expect(picks([watched, started])).toEqual([
			{
				kind: 'resumeEpisode',
				seriesId: title('tv', 9).id,
				episode: { season: 1, episode: 2 },
				entry: started
			}
		]);
	});

	it('goes on after the latest episode once it is watched', () => {
		const started = progress(episode(9, 1, 5), {
			position: 700,
			changedAt: '2026-12-06T20:00:00.000Z'
		});
		const watched = progress(episode(9, 1, 2), {
			watched: true,
			changedAt: '2026-12-06T21:00:00.000Z'
		});
		expect(picks([started, watched])).toEqual([
			{
				kind: 'nextEpisode',
				seriesId: title('tv', 9).id,
				after: { season: 1, episode: 2 },
				entry: watched
			}
		]);
	});

	it('goes on after the last episode of a season marked watched at once', () => {
		const entries = [3, 1, 2].map((number) => progress(episode(9, 2, number), { watched: true }));
		expect(picks(entries)).toMatchObject([
			{ kind: 'nextEpisode', after: { season: 2, episode: 3 } }
		]);
	});

	it('never goes on after a watched special', () => {
		const special = progress(episode(9, 0, 1), { watched: true });
		expect(picks([special])).toEqual([]);
	});

	it('leaves out a title removed from it, until its progress changes', () => {
		const removed = progress(movie(1), { position: 600, removedFromContinueWatching: true });
		expect(picks([removed])).toEqual([]);
		const series = [
			progress(episode(9, 1, 1), { position: 600, changedAt: '2026-12-06T20:00:00.000Z' }),
			progress(episode(9, 1, 2), {
				position: 600,
				removedFromContinueWatching: true,
				changedAt: '2026-12-06T21:00:00.000Z'
			})
		];
		expect(picks(series)).toEqual([]);
	});

	it('puts the most recent first, and offers at most the maximum', () => {
		const entries = Array.from({ length: MAXIMUM_CONTINUE_WATCHING + 5 }, (_, index) =>
			progress(movie(index + 1), {
				position: 600,
				changedAt: new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString()
			})
		);
		const offered = picks(entries);
		expect(offered).toHaveLength(MAXIMUM_CONTINUE_WATCHING);
		expect(offered[0]).toMatchObject({ kind: 'movie', id: MAXIMUM_CONTINUE_WATCHING + 5 });
		expect(offered.at(-1)).toMatchObject({ kind: 'movie', id: 6 });
	});
});

describe('watchedTitles', () => {
	it('lists the titles with something watched, the most recently watched first', () => {
		const entries = [
			progress(movie(1), { watched: true, changedAt: '2026-12-01T00:00:00.000Z' }),
			progress(episode(9, 1, 1), { watched: true, changedAt: '2026-12-03T00:00:00.000Z' }),
			progress(episode(9, 1, 2), { position: 900, changedAt: '2026-12-05T00:00:00.000Z' }),
			progress(movie(2), { position: 900, changedAt: '2026-12-04T00:00:00.000Z' })
		];
		expect(watchedTitles(entries)).toEqual([title('tv', 9), title('movie', 1)]);
	});
});
