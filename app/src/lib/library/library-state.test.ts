/**
 * Tests of the library state: what it reads, what it saves and when, its bounds, and its storage
 * rule (entries that couldn't be read are never overwritten, until read again or cleared).
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { seasonNumberSchema, type SeasonNumber } from '#lib/catalog/ids.ts';
import { tmdbId } from '#lib/catalog/fixtures/values.ts';
import { fixedClock, type Clock } from '#lib/clock.ts';
import { failure, success, type Result } from '#lib/result.ts';
import { seconds } from '#lib/seconds.ts';
import { episode, movie, progress, title } from './fixtures/entries.ts';
import type { EntriesWrite, EntryStore, StorageError, StoredEntry } from './library-database.ts';
import { LibraryState, type LibraryStore } from './library-state.svelte.ts';
import { storedRecord } from './stored-record.ts';
import {
	MAXIMUM_PROGRESS_ENTRIES,
	PROGRESS_FORMAT,
	progressKey,
	type ProgressEntry
} from './watch-progress.ts';

const NOON = '2026-12-07T12:00:00.000Z';

/**
 * A store holding entries, whose reads fail while `failReads` is set, writes while `failWrites`
 * is, and writes that clear while `failClear` is. While `holdWrites` is set, writes finish only
 * when {@link FakeStore.finishWrite} is called.
 */
class FakeStore implements LibraryStore {
	failReads = false;
	failWrites: StorageError | undefined;
	failClear = false;
	holdWrites = false;
	readonly stores: Record<EntryStore, Map<string, unknown>> = {
		progress: new Map(),
		watchlist: new Map()
	};
	readonly writes: EntriesWrite[] = [];
	readonly #held: (() => void)[] = [];

	constructor(progressEntries: readonly ProgressEntry[] = []) {
		for (const entry of progressEntries) {
			this.stores.progress.set(progressKey(entry.media), storedRecord(PROGRESS_FORMAT, entry));
		}
	}

	/** How many writes emptied the stores first. */
	get cleared(): number {
		return this.writes.filter((write) => write.clear).length;
	}

	readEntries(store: EntryStore): Promise<Result<readonly StoredEntry[], StorageError>> {
		if (this.failReads) return Promise.resolve(failure({ kind: 'failed' }));
		const entries = [...this.stores[store]].map(([key, record]) => ({ key, record }));
		return Promise.resolve(success(entries));
	}

	writeEntries(write: EntriesWrite): Promise<Result<undefined, StorageError>> {
		this.writes.push(write);
		const outcome = (): Result<undefined, StorageError> => {
			if (this.failWrites !== undefined) return failure(this.failWrites);
			if (write.clear && this.failClear) return failure({ kind: 'failed' });
			for (const store of ['progress', 'watchlist'] as const) {
				if (write.clear) this.stores[store].clear();
				for (const entry of write[store].put) this.stores[store].set(entry.key, entry.record);
				for (const key of write[store].delete) this.stores[store].delete(key);
			}
			return success(undefined);
		};
		if (!this.holdWrites) return Promise.resolve(outcome());
		return new Promise((resolve) => {
			this.#held.push(() => {
				resolve(outcome());
			});
		});
	}

	/** Finishes the oldest held write, as the store stands now. */
	finishWrite(): void {
		this.#held.shift()?.();
	}
}

async function openWith(store: FakeStore, clock: Clock = fixedClock(NOON)): Promise<LibraryState> {
	return LibraryState.open(success(store), clock);
}

/** Lets the state's writes finish. */
async function settle(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('LibraryState', () => {
	it('reads the stored progress, and resumes started videos only', async () => {
		const started = progress(movie(1), { position: 600, changedAt: '2026-12-01T00:00:00.000Z' });
		const watched = progress(movie(2), { watched: true });
		const library = await openWith(new FakeStore([started, watched]));
		expect(library.storage).toEqual({ kind: 'saving' });
		expect(library.progressOf(movie(1))).toEqual(started);
		expect(library.savedPosition(movie(1))).toBe(600);
		expect(library.savedPosition(movie(2))).toBeUndefined();
		expect(library.progressFor(title('movie', 1))).toBe(0.2);
		expect(library.history).toEqual([title('movie', 2)]);
	});

	it('saves progress, keeping a video watched once it is', async () => {
		const store = new FakeStore([progress(movie(1), { watched: true })]);
		const library = await openWith(store);
		library.record(movie(1), { position: seconds(120), duration: undefined, watched: false });
		await settle();
		const rewatched = progress(movie(1), {
			position: 120,
			watched: true,
			changedAt: NOON,
			playedAt: NOON
		});
		expect(library.progressOf(movie(1))).toEqual(rewatched);
		expect(store.stores.progress.get('movie:1')).toEqual(storedRecord(PROGRESS_FORMAT, rewatched));
		// A rewatch stopped partway resumes, and is in continue watching again.
		expect(library.savedPosition(movie(1))).toBe(120);
		expect(library.continueWatching).toMatchObject([{ kind: 'movie', entry: rewatched }]);

		// Watched again: it starts over next time.
		library.record(movie(1), { position: seconds(2900), duration: undefined, watched: true });
		expect(library.progressOf(movie(1))).toMatchObject({ position: 0, watched: true });
		expect(library.savedPosition(movie(1))).toBeUndefined();
		expect(library.continueWatching).toEqual([]);
	});

	it('marks videos watched, and unwatched back to the start', async () => {
		const store = new FakeStore([progress(episode(9, 1, 1), { position: 600 })]);
		const library = await openWith(store);
		library.mark([episode(9, 1, 1), episode(9, 1, 2)], true);
		expect(library.progressOf(episode(9, 1, 2))?.watched).toBe(true);
		expect(library.progressOf(episode(9, 1, 1))).toMatchObject({ watched: true, position: 0 });

		library.mark([episode(9, 1, 1), episode(9, 1, 3)], false);
		expect(library.progressOf(episode(9, 1, 1))).toMatchObject({ watched: false, position: 0 });
		// An unwatched video without progress gets none.
		expect(library.progressOf(episode(9, 1, 3))).toBeUndefined();
		await settle();
		expect(store.writes.map((write) => write.progress.put.map((entry) => entry.key))).toEqual([
			['episode:9:1:1', 'episode:9:1:2'],
			['episode:9:1:1']
		]);
	});

	it('counts the watched episodes of a season, without its episode 0', async () => {
		const library = await openWith(new FakeStore([]));
		library.mark([episode(9, 1, 0), episode(9, 1, 1), episode(9, 1, 2), episode(9, 2, 1)], true);
		library.mark([episode(8, 1, 1)], true);
		const seasonNumber = (number: number): SeasonNumber => v.parse(seasonNumberSchema, number);
		expect(library.watchedEpisodes(tmdbId(9), seasonNumber(1))).toBe(2);
		expect(library.watchedEpisodes(tmdbId(9), seasonNumber(2))).toBe(1);
	});

	it('takes a title out of continue watching until it plays again', async () => {
		const library = await openWith(new FakeStore([progress(movie(1), { position: 600 })]));
		expect(library.isInContinueWatching(title('movie', 1))).toBe(true);
		library.removeFromContinueWatching(title('movie', 1));
		expect(library.continueWatching).toEqual([]);
		expect(library.isInContinueWatching(title('movie', 1))).toBe(false);
		expect(library.savedPosition(movie(1))).toBe(600);
		expect(library.pickFor(title('movie', 1))).toMatchObject({ kind: 'movie' });
		library.record(movie(1), { position: seconds(700), duration: seconds(3000), watched: false });
		expect(library.continueWatching).toHaveLength(1);
	});

	it('keeps a series’ place through hand marks and its removal from continue watching', async () => {
		let time = Date.parse(NOON);
		const library = await openWith(new FakeStore(), { now: () => time });
		library.record(episode(9, 2, 3), {
			position: seconds(700),
			duration: seconds(3000),
			watched: false
		});
		const place = { kind: 'episode', episode: { season: 2, episode: 3 } };

		time += 1000;
		library.mark([episode(9, 1, 1), episode(9, 1, 2)], true);
		expect(library.pickFor(title('tv', 9))).toMatchObject(place);
		time += 1000;
		library.mark([episode(9, 1, 1)], false);
		expect(library.pickFor(title('tv', 9))).toMatchObject(place);

		time += 1000;
		library.removeFromContinueWatching(title('tv', 9));
		expect(library.continueWatching).toEqual([]);
		expect(library.pickFor(title('tv', 9))).toMatchObject(place);
		expect(library.progressFor(title('tv', 9))).toBeCloseTo(700 / 3000);

		// Marking the place watched moves it on, and the title stays out of continue watching.
		time += 1000;
		library.mark([episode(9, 2, 3)], true);
		expect(library.pickFor(title('tv', 9))).toMatchObject({
			kind: 'nextEpisode',
			after: { season: 2, episode: 3 }
		});
		expect(library.continueWatching).toEqual([]);

		time += 1000;
		library.record(episode(9, 2, 4), {
			position: seconds(60),
			duration: undefined,
			watched: false
		});
		expect(library.continueWatching).toMatchObject([
			{ kind: 'episode', episode: { season: 2, episode: 4 } }
		]);
	});

	it('adds titles to the watchlist and removes them, the last added first', async () => {
		let time = Date.parse(NOON);
		const store = new FakeStore();
		const library = await openWith(store, { now: () => time });
		library.setInWatchlist(title('movie', 1), true);
		time += 1000;
		library.setInWatchlist(title('tv', 1), true);
		library.setInWatchlist(title('tv', 1), true);
		expect(library.watchlist).toEqual([title('tv', 1), title('movie', 1)]);
		expect(library.isInWatchlist(title('tv', 1))).toBe(true);

		library.setInWatchlist(title('movie', 1), false);
		await settle();
		expect(library.watchlist).toEqual([title('tv', 1)]);
		expect([...store.stores.watchlist.keys()]).toEqual(['tv:1']);
	});

	it('drops the oldest progress beyond the maximum, on the device too', async () => {
		const entries = Array.from({ length: MAXIMUM_PROGRESS_ENTRIES }, (_, index) =>
			progress(movie(index + 1), {
				position: 600,
				changedAt: new Date(Date.UTC(2026, 10, 1, 0, 0, index)).toISOString()
			})
		);
		const store = new FakeStore(entries);
		const library = await openWith(store);
		library.record(episode(9, 1, 1), {
			position: seconds(60),
			duration: undefined,
			watched: false
		});
		await settle();
		expect(library.progressOf(movie(1))).toBeUndefined();
		expect(library.progressOf(movie(2))).toBeDefined();
		expect(store.writes.at(-1)?.progress).toMatchObject({
			put: [{ key: 'episode:9:1:1' }],
			delete: ['movie:1']
		});
		expect(store.stores.progress.size).toBe(MAXIMUM_PROGRESS_ENTRIES);
	});

	it('starts each write with its change, without waiting for the writes before it', async () => {
		const store = new FakeStore();
		store.holdWrites = true;
		const library = await openWith(store);
		library.setInWatchlist(title('movie', 1), true);
		library.mark([movie(2)], true);
		// Both are issued before anything else runs: a page loaded or closed now keeps them.
		expect(store.writes.map((write) => [write.watchlist.put, write.progress.put])).toEqual([
			[[expect.objectContaining({ key: 'movie:1' })], []],
			[[], [expect.objectContaining({ key: 'movie:2' })]]
		]);

		// The first fails: what it carried is stored with the next write.
		store.failWrites = { kind: 'full' };
		store.finishWrite();
		await settle();
		expect(library.storage).toEqual({ kind: 'failing', error: { kind: 'full' } });
		store.failWrites = undefined;
		store.finishWrite();
		await settle();
		expect(library.storage).toEqual({ kind: 'saving' });
		library.setInWatchlist(title('tv', 3), true);
		expect(store.writes.at(-1)?.watchlist.put.map((entry) => entry.key)).toEqual([
			'movie:1',
			'tv:3'
		]);
		store.finishWrite();
		await settle();
		expect([...store.stores.watchlist.keys()]).toEqual(['movie:1', 'tv:3']);
		expect([...store.stores.progress.keys()]).toEqual(['movie:2']);
	});

	it('shows that saving fails, and saves again once a write succeeds', async () => {
		const store = new FakeStore();
		const library = await openWith(store);
		store.failWrites = { kind: 'full' };
		library.setInWatchlist(title('movie', 1), true);
		await settle();
		expect(library.storage).toEqual({ kind: 'failing', error: { kind: 'full' } });
		store.failWrites = undefined;
		library.setInWatchlist(title('movie', 2), true);
		await settle();
		expect(library.storage).toEqual({ kind: 'saving' });
	});

	it('stores what a failed write didn’t with the next write, deletions included', async () => {
		const store = new FakeStore([progress(movie(1), { position: 600 })]);
		const library = await openWith(store);
		library.setInWatchlist(title('movie', 1), true);
		await settle();
		store.failWrites = { kind: 'full' };
		library.setInWatchlist(title('movie', 1), false);
		library.setInWatchlist(title('tv', 2), true);
		library.record(movie(1), { position: seconds(700), duration: undefined, watched: false });
		await settle();
		expect(library.storage).toEqual({ kind: 'failing', error: { kind: 'full' } });

		store.failWrites = undefined;
		library.setInWatchlist(title('tv', 3), true);
		await settle();
		expect(library.storage).toEqual({ kind: 'saving' });
		expect([...store.stores.watchlist.keys()]).toEqual(['tv:2', 'tv:3']);
		expect(store.stores.progress.get('movie:1')).toEqual(
			storedRecord(
				PROGRESS_FORMAT,
				progress(movie(1), { position: 700, changedAt: NOON, playedAt: NOON })
			)
		);
		// Once stored, an entry isn't written again.
		library.setInWatchlist(title('tv', 4), true);
		await settle();
		expect(store.writes.at(-1)).toEqual({
			clear: false,
			progress: { put: [], delete: [] },
			watchlist: { put: [expect.objectContaining({ key: 'tv:4' })], delete: [] }
		});
	});

	it('clears the stored library with the next write when clearing failed', async () => {
		const store = new FakeStore([progress(movie(1), { position: 600 })]);
		const library = await openWith(store);
		store.failClear = true;
		library.clear();
		await settle();
		expect(library.storage).toEqual({ kind: 'failing', error: { kind: 'failed' } });

		store.failClear = false;
		library.setInWatchlist(title('tv', 2), true);
		await settle();
		expect(store.cleared).toBe(2);
		expect(library.storage).toEqual({ kind: 'saving' });
		expect([...store.stores.progress.keys()]).toEqual([]);
		expect([...store.stores.watchlist.keys()]).toEqual(['tv:2']);
	});

	it('replaces the stored library, and stores it again with the next write when that failed', async () => {
		const store = new FakeStore([progress(movie(1), { position: 600 })]);
		const library = await openWith(store);
		store.failWrites = { kind: 'failed' };
		library.replace({ progress: [progress(movie(2), { position: 60 })], watchlist: [] });
		await settle();
		expect(library.storage).toEqual({ kind: 'failing', error: { kind: 'failed' } });
		expect(library.savedPosition(movie(1))).toBeUndefined();
		expect(library.savedPosition(movie(2))).toBe(60);
		expect([...store.stores.progress.keys()]).toEqual(['movie:1']);

		store.failWrites = undefined;
		library.setInWatchlist(title('tv', 3), true);
		await settle();
		expect(library.storage).toEqual({ kind: 'saving' });
		expect([...store.stores.progress.keys()]).toEqual(['movie:2']);
		expect([...store.stores.watchlist.keys()]).toEqual(['tv:3']);

		library.replace({ progress: [], watchlist: [] });
		await settle();
		expect([...store.stores.progress.keys()]).toEqual([]);
		expect([...store.stores.watchlist.keys()]).toEqual([]);
	});

	it('writes nothing after a failed read, until reading again succeeds', async () => {
		const store = new FakeStore([progress(movie(1), { position: 600 })]);
		store.failReads = true;
		const library = await openWith(store);
		expect(library.storage).toEqual({ kind: 'unread' });
		library.record(movie(2), { position: seconds(60), duration: undefined, watched: false });
		await settle();
		expect(store.writes).toEqual([]);

		store.failReads = false;
		await library.readAgain();
		expect(library.storage).toEqual({ kind: 'saving' });
		expect(library.savedPosition(movie(1))).toBe(600);
		library.record(movie(2), { position: seconds(60), duration: undefined, watched: false });
		await settle();
		expect(store.writes).toHaveLength(1);
	});

	it('writes nothing over entries of another version until the library is cleared', async () => {
		const store = new FakeStore();
		store.stores.progress.set('movie:1', { format: 'stargazing.progress', version: 1, value: {} });
		const library = await openWith(store);
		expect(library.storage).toEqual({
			kind: 'unreadable',
			error: { kind: 'unsupportedVersion', found: 1, expected: 0 }
		});
		library.setInWatchlist(title('movie', 1), true);
		await settle();
		expect(store.writes).toEqual([]);

		library.clear();
		await settle();
		expect(store.cleared).toBe(1);
		expect(library.storage).toEqual({ kind: 'saving' });
		expect(library.watchlist).toEqual([]);
	});

	it('refuses an entry stored under another key than its own', async () => {
		const store = new FakeStore();
		store.stores.progress.set('movie:2', storedRecord(PROGRESS_FORMAT, progress(movie(1))));
		const library = await openWith(store);
		expect(library.storage).toEqual({ kind: 'unreadable', error: { kind: 'invalid' } });
	});

	it('keeps the library in memory without storage', async () => {
		const library = await LibraryState.open(failure({ kind: 'unavailable' }), fixedClock(NOON));
		expect(library.storage).toEqual({ kind: 'unavailable' });
		library.record(movie(1), { position: seconds(60), duration: undefined, watched: false });
		expect(library.savedPosition(movie(1))).toBe(60);
	});
});
