/**
 * Tests of the merge rule a restore with "merge" applies, and of the library's bounds.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './settings.ts';
import { episode, listed, movie, progress, title } from './fixtures/entries.ts';
import { mergeLibraries, mergeProgress, mergeWatchlist, oldestBeyond } from './library-contents.ts';
import { MAXIMUM_PROGRESS_ENTRIES } from './watch-progress.ts';
import { MAXIMUM_WATCHLIST_ENTRIES } from './watchlist.ts';

const EARLY = '2026-12-01T08:00:00.000Z';
const LATE = '2026-12-05T21:30:00.000Z';

describe('mergeProgress', () => {
	it('keeps the entry changed later, whichever side it is on', () => {
		const currentLater = progress(movie(1), { position: 100, changedAt: LATE });
		const backupEarlier = progress(movie(1), { position: 2000, changedAt: EARLY });
		expect(mergeProgress([currentLater], [backupEarlier])).toEqual([currentLater]);

		const currentEarlier = progress(movie(2), { position: 2000, changedAt: EARLY });
		const backupLater = progress(movie(2), { position: 100, watched: true, changedAt: LATE });
		expect(mergeProgress([currentEarlier], [backupLater])).toEqual([backupLater]);
	});

	it('keeps the larger position when both changed at the same moment', () => {
		const smaller = progress(episode(5, 1, 1), { position: 300, changedAt: LATE });
		const larger = progress(episode(5, 1, 1), { position: 301, changedAt: LATE });
		expect(mergeProgress([smaller], [larger])).toEqual([larger]);
		expect(mergeProgress([larger], [smaller])).toEqual([larger]);
	});

	it('keeps the entries only one side has', () => {
		const onlyCurrent = progress(movie(1));
		const onlyBackup = progress(episode(5, 1, 2));
		expect(mergeProgress([onlyCurrent], [onlyBackup])).toEqual([onlyCurrent, onlyBackup]);
	});

	it('drops the oldest entries beyond the maximum', () => {
		const current = Array.from({ length: MAXIMUM_PROGRESS_ENTRIES }, (_, index) =>
			progress(movie(index + 1), { changedAt: LATE })
		);
		const oldest = progress(movie(MAXIMUM_PROGRESS_ENTRIES + 1), { changedAt: EARLY });
		const merged = mergeProgress(current, [oldest]);
		expect(merged).toHaveLength(MAXIMUM_PROGRESS_ENTRIES);
		expect(merged).not.toContain(oldest);
	});
});

describe('mergeWatchlist', () => {
	it('keeps every title of both, each added at the earlier date', () => {
		const merged = mergeWatchlist(
			[listed(title('movie', 1), LATE), listed(title('tv', 2), EARLY)],
			[listed(title('movie', 1), EARLY), listed(title('tv', 2), LATE), listed(title('tv', 3), LATE)]
		);
		expect(merged).toEqual([
			listed(title('movie', 1), EARLY),
			listed(title('tv', 2), EARLY),
			listed(title('tv', 3), LATE)
		]);
	});

	it('tells a movie and a series with the same id apart', () => {
		const merged = mergeWatchlist(
			[listed(title('movie', 7), LATE)],
			[listed(title('tv', 7), LATE)]
		);
		expect(merged).toHaveLength(2);
	});

	it('drops the titles added first beyond the maximum', () => {
		const current = Array.from({ length: MAXIMUM_WATCHLIST_ENTRIES }, (_, index) =>
			listed(title('movie', index + 1), LATE)
		);
		const oldest = listed(title('tv', 1), EARLY);
		expect(mergeWatchlist(current, [oldest])).not.toContain(oldest);
	});
});

describe('mergeLibraries', () => {
	it('takes the settings from the backup', () => {
		const current = { progress: [], watchlist: [], settings: DEFAULT_SETTINGS };
		const backupSettings = { ...DEFAULT_SETTINGS, showAdult: true, seekStep: 30 as const };
		const backup = { progress: [], watchlist: [], settings: backupSettings };
		expect(mergeLibraries(current, backup).settings).toEqual(backupSettings);
	});
});

describe('oldestBeyond', () => {
	it('drops nothing within the maximum', () => {
		expect(oldestBeyond([progress(movie(1))], 1, (entry) => entry.changedAt)).toEqual([]);
	});

	it('drops the oldest first', () => {
		const old = progress(movie(1), { changedAt: EARLY });
		const recent = progress(movie(2), { changedAt: LATE });
		const middle = progress(movie(3), { changedAt: '2026-12-03T00:00:00.000Z' });
		expect(oldestBeyond([recent, old, middle], 1, (entry) => entry.changedAt)).toEqual([
			old,
			middle
		]);
	});
});
