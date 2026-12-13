/**
 * Tests of each title's place, of what "continue watching" offers from it, and of the history of
 * watched titles.
 * @module
 */

import { describe, expect, it } from 'vitest';
import {
	continueWatching,
	MAXIMUM_CONTINUE_WATCHING,
	pickOf,
	placesByTitle,
	watchedTitles
} from './continue-watching.ts';
import { episode, movie, progress, title } from './fixtures/entries.ts';
import type { ProgressEntry } from './watch-progress.ts';

function picks(entries: readonly ProgressEntry[]) {
	return continueWatching(placesByTitle(entries));
}

function placeOf(entries: readonly ProgressEntry[]) {
	const place = placesByTitle(entries).get('tv:9');
	return place === undefined ? undefined : pickOf(place);
}

const EVENING = '2026-12-06T20:00:00.000Z';
const NIGHT = '2026-12-06T21:00:00.000Z';
const NEXT_DAY = '2026-12-07T09:00:00.000Z';

describe('placesByTitle', () => {
	it('places a series at the episode played last, whatever was marked since', () => {
		const played = progress(episode(9, 2, 4), {
			position: 700,
			changedAt: EVENING,
			playedAt: EVENING
		});
		const markedEarlier = progress(episode(9, 1, 1), { watched: true, changedAt: NIGHT });
		const unmarkedEarlier = progress(episode(9, 1, 2), {
			changedAt: NEXT_DAY,
			playedAt: '2026-12-01T20:00:00.000Z'
		});
		expect(placeOf([played, markedEarlier, unmarkedEarlier])).toEqual({
			kind: 'episode',
			seriesId: title('tv', 9).id,
			episode: { season: 2, episode: 4 },
			entry: played
		});
	});

	it('goes on after the place once it is watched, marked by hand or played', () => {
		const marked = progress(episode(9, 2, 4), {
			watched: true,
			changedAt: NIGHT,
			playedAt: EVENING
		});
		expect(placeOf([marked])).toMatchObject({
			kind: 'nextEpisode',
			after: { season: 2, episode: 4 }
		});
	});

	it('plays the place again once it is marked unwatched', () => {
		const unmarked = progress(episode(9, 2, 4), { changedAt: NIGHT, playedAt: EVENING });
		expect(placeOf([unmarked])).toMatchObject({
			kind: 'episode',
			episode: { season: 2, episode: 4 }
		});
	});

	it('resumes a watched episode played again partway', () => {
		const rewatched = progress(episode(9, 1, 1), {
			watched: true,
			position: 600,
			changedAt: NIGHT,
			playedAt: NIGHT
		});
		expect(placeOf([rewatched])).toMatchObject({ kind: 'episode', entry: rewatched });
	});

	it('without playback, goes on after the last episode marked watched', () => {
		const entries = [
			...[3, 1, 2].map((number) =>
				progress(episode(9, 2, number), { watched: true, changedAt: EVENING })
			),
			progress(episode(9, 1, 1), { watched: false, changedAt: NIGHT })
		];
		expect(placeOf(entries)).toMatchObject({
			kind: 'nextEpisode',
			after: { season: 2, episode: 3 }
		});
		expect(placeOf([progress(episode(9, 1, 1))])).toBeUndefined();
	});

	it('never goes on after a watched special', () => {
		const special = progress(episode(9, 0, 1), { watched: true, playedAt: EVENING });
		expect(placeOf([special])).toBeUndefined();
	});
});

describe('continueWatching', () => {
	it('offers a started movie, rewatched ones included, and leaves out the others', () => {
		const started = progress(movie(1), { position: 600 });
		expect(picks([started])).toEqual([{ kind: 'movie', id: title('movie', 1).id, entry: started }]);
		expect(picks([progress(movie(2), { position: 0.05 })])).toEqual([]);
		expect(picks([progress(movie(3), { watched: true })])).toEqual([]);
		expect(picks([progress(movie(4), { position: 900, watched: true })])).toHaveLength(1);
	});

	it('leaves out a title removed from it', () => {
		const removed = progress(movie(1), { position: 600, removedFromContinueWatching: true });
		expect(picks([removed])).toEqual([]);
		const series = [
			progress(episode(9, 1, 1), { position: 600, playedAt: EVENING, changedAt: NIGHT }),
			progress(episode(9, 1, 2), {
				position: 600,
				removedFromContinueWatching: true,
				playedAt: NIGHT,
				changedAt: NIGHT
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
