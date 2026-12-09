/**
 * The watch progress and the watchlist as the interface sees them (AGENTS.md, Library): a state
 * class read from the library database when the app starts, saving every change, and what follows
 * from them ("continue watching", the history of watched titles). The settings have their own
 * state class. Storage failures never stop the app: the library then lives in memory, and
 * {@link LibraryState.storage} tells the shell which notice to show. Stored entries that couldn't
 * be read are never overwritten: nothing is written until they are read again
 * ({@link LibraryState.readAgain}) or the user clears the library. Both lists are bounded: past
 * their maximum, the oldest entries are dropped.
 * @module
 */

import { createContext } from 'svelte';
import type { TitleKey } from '#lib/catalog/ids.ts';
import { systemClock, type Clock } from '#lib/clock.ts';
import { success, type Result } from '#lib/result.ts';
import { seconds, type Seconds } from '#lib/seconds.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import {
	continueWatching,
	pickOf,
	placesByTitle,
	watchedTitles,
	type ContinueWatchingPick
} from './continue-watching.ts';
import type { LibraryContents } from './library-contents.ts';
import type { EntryStore, LibraryDatabase, StorageError } from './library-database.ts';
import { mayWrite, type StorageStatus } from './storage-status.ts';
import {
	changeOf,
	noEntries,
	readEntries,
	withChanges,
	withoutEntry,
	type Entries,
	type EntryRules
} from './stored-entries.ts';
import type { StoredDataError } from './stored-record.ts';
import { compareTimestamps, now } from './timestamp.ts';
import {
	MAXIMUM_PROGRESS_ENTRIES,
	PROGRESS_FORMAT,
	progressFraction,
	progressKey,
	savedPosition,
	titleKey,
	type ProgressEntry
} from './watch-progress.ts';
import { MAXIMUM_WATCHLIST_ENTRIES, WATCHLIST_FORMAT, type WatchlistEntry } from './watchlist.ts';

/** The storage the library's entries are kept in: the library database, or a fake one in tests. */
export type LibraryStore = Pick<
	LibraryDatabase,
	'readEntries' | 'changeEntries' | 'clearEntries' | 'replaceEntries'
>;

/** Where playback of a movie or episode stands, as the player saves it. */
export interface ProgressUpdate {
	readonly position: Seconds;
	readonly duration: Seconds | undefined;
	/** Whether playback made it watched (see `reachesWatched`). */
	readonly watched: boolean;
}

/** What reading one entry store gave. */
type Loaded<Entry> =
	| { readonly kind: 'entries'; readonly entries: Entries<Entry> }
	| { readonly kind: 'storageError' }
	| { readonly kind: 'unreadable'; readonly error: StoredDataError };

const PROGRESS_RULES: EntryRules<ProgressEntry> = {
	format: PROGRESS_FORMAT,
	keyOf: (entry) => progressKey(entry.media),
	maximum: MAXIMUM_PROGRESS_ENTRIES,
	time: (entry) => entry.changedAt
};

const WATCHLIST_RULES: EntryRules<WatchlistEntry> = {
	format: WATCHLIST_FORMAT,
	keyOf: (entry) => titleKey(entry.title),
	maximum: MAXIMUM_WATCHLIST_ENTRIES,
	time: (entry) => entry.addedAt
};

async function load<Entry>(
	store: LibraryStore,
	name: EntryStore,
	rules: EntryRules<Entry>
): Promise<Loaded<Entry>> {
	const stored = await store.readEntries(name);
	if (!stored.ok) return { kind: 'storageError' };
	const entries = readEntries(stored.value, rules);
	return entries.ok
		? { kind: 'entries', entries: entries.value }
		: { kind: 'unreadable', error: entries.error };
}

/** What reading both entry stores gave. */
interface StoredEntries {
	readonly progress: Loaded<ProgressEntry>;
	readonly watchlist: Loaded<WatchlistEntry>;
}

async function loadAll(store: LibraryStore): Promise<StoredEntries> {
	const [progress, watchlist] = await Promise.all([
		load(store, 'progress', PROGRESS_RULES),
		load(store, 'watchlist', WATCHLIST_RULES)
	]);
	return { progress, watchlist };
}

/** The library's watch progress and watchlist. Create one with {@link LibraryState.open}. */
export class LibraryState {
	#progress: Entries<ProgressEntry> = $state.raw(noEntries());
	#watchlist: Entries<WatchlistEntry> = $state.raw(noEntries());
	storage: StorageStatus = $state({ kind: 'saving' });

	readonly #places = $derived(placesByTitle(this.#progress.values()));
	/** What "continue watching" offers, the most recent first. */
	readonly continueWatching: readonly ContinueWatchingPick[] = $derived(
		continueWatching(this.#places)
	);
	/** The titles with something watched, the most recent first. */
	readonly history: readonly TitleKey[] = $derived(watchedTitles(this.#progress.values()));
	/** The watchlist's titles, the last added first. */
	readonly watchlist: readonly TitleKey[] = $derived(
		[...this.#watchlist.values()]
			.toSorted((first, second) => compareTimestamps(second.addedAt, first.addedAt))
			.map((entry) => entry.title)
	);

	readonly #store: LibraryStore | undefined;
	readonly #clock: Clock;
	#listeners: readonly (() => void)[] = [];
	/** Writes run one after another, in the order of the changes. */
	#writes: Promise<void> = Promise.resolve();
	/**
	 * The keys whose entry on the device may differ from the one in memory, by store, as failed
	 * writes leave them: the next write stores them again. Only queued writes change them.
	 */
	readonly #unsaved: Record<EntryStore, Set<string>> = {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping of writes, never shown
		progress: new Set(),
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping of writes, never shown
		watchlist: new Set()
	};
	/** Clearing the stored entries hasn't succeeded yet: the next write clears them first. */
	#clearPending = false;

	private constructor(store: LibraryStore | undefined, clock: Clock) {
		this.#store = store;
		this.#clock = clock;
	}

	/**
	 * The library stored on the device, or an empty one when there is none or no storage.
	 *
	 * @param opened The storage, as opening it went: the library database, or a fake one in tests.
	 */
	static async open(
		opened: Result<LibraryStore, StorageError>,
		clock: Clock = systemClock
	): Promise<LibraryState> {
		if (!opened.ok) {
			const state = new LibraryState(undefined, clock);
			state.storage = { kind: 'unavailable' };
			return state;
		}
		const state = new LibraryState(opened.value, clock);
		state.#receive(await loadAll(opened.value));
		return state;
	}

	/** Whether the library holds no progress and no watchlist entry. */
	get isEmpty(): boolean {
		return this.#progress.size === 0 && this.#watchlist.size === 0;
	}

	/** Every progress entry and every watchlist entry, as a backup holds them. */
	entries(): Pick<LibraryContents, 'progress' | 'watchlist'> {
		return { progress: [...this.#progress.values()], watchlist: [...this.#watchlist.values()] };
	}

	/**
	 * Calls `listener` after each change of the watch progress or the watchlist. Returns the
	 * function that stops calling it.
	 */
	listen(listener: () => void): () => void {
		this.#listeners = [...this.#listeners, listener];
		return () => {
			this.#listeners = this.#listeners.filter((each) => each !== listener);
		};
	}

	/** The progress of `media`, if any. */
	progressOf(media: StreamMedia): ProgressEntry | undefined {
		return this.#progress.get(progressKey(media));
	}

	/** Where `media` resumes, when it is started (see `savedPosition`). */
	savedPosition(media: StreamMedia): Seconds | undefined {
		return savedPosition(this.progressOf(media));
	}

	/**
	 * What playing `title` goes on with, from its place, if anything: removing it from "continue
	 * watching" doesn't change it.
	 */
	pickFor(title: TitleKey): ContinueWatchingPick | undefined {
		const place = this.#places.get(titleKey(title));
		return place === undefined ? undefined : pickOf(place);
	}

	/** Whether "continue watching" offers `title`. */
	isInContinueWatching(title: TitleKey): boolean {
		const place = this.#places.get(titleKey(title));
		return place !== undefined && !place.removedFromContinueWatching && pickOf(place) !== undefined;
	}

	/** How far the movie or episode at `title`'s place is, from 0 to 1, when it is started. */
	progressFor(title: TitleKey): number | undefined {
		return progressFraction(this.#places.get(titleKey(title)));
	}

	/**
	 * Saves where playback of `media` stands: it becomes its title's place. Once watched, it stays
	 * watched, and its position goes back to the start whenever playback makes it watched again.
	 */
	record(media: StreamMedia, update: ProgressUpdate): void {
		const previous = this.progressOf(media);
		const changedAt = now(this.#clock);
		this.#putProgress([
			{
				media,
				position: update.watched ? seconds(0) : update.position,
				duration: update.duration ?? previous?.duration,
				watched: (previous?.watched ?? false) || update.watched,
				changedAt,
				playedAt: changedAt,
				removedFromContinueWatching: false
			}
		]);
	}

	/**
	 * Marks every one of `medias` watched or unwatched, back to the start either way. Unwatched
	 * videos without progress are left alone. Marking never makes an entry its title's place, nor
	 * puts a title back in "continue watching".
	 */
	mark(medias: readonly StreamMedia[], watched: boolean): void {
		const changedAt = now(this.#clock);
		const entries = medias.flatMap((media): ProgressEntry[] => {
			const previous = this.progressOf(media);
			if (!watched && previous === undefined) return [];
			const entry: ProgressEntry = {
				media,
				position: seconds(0),
				duration: previous?.duration,
				watched,
				changedAt,
				playedAt: previous?.playedAt,
				removedFromContinueWatching: previous?.removedFromContinueWatching ?? false
			};
			return [entry];
		});
		this.#putProgress(entries);
	}

	/**
	 * Takes `title` out of "continue watching", until it plays again. Its place stays: playing it
	 * still goes on from there.
	 */
	removeFromContinueWatching(title: TitleKey): void {
		const place = this.#places.get(titleKey(title));
		if (place === undefined || place.removedFromContinueWatching) return;
		this.#putProgress([
			{ ...place, changedAt: now(this.#clock), removedFromContinueWatching: true }
		]);
	}

	/** Whether `title` is on the watchlist. */
	isInWatchlist(title: TitleKey): boolean {
		return this.#watchlist.has(titleKey(title));
	}

	/** Adds `title` to the watchlist, or removes it. */
	setInWatchlist(title: TitleKey, inWatchlist: boolean): void {
		const key = titleKey(title);
		if (this.#watchlist.has(key) === inWatchlist) return;
		if (!inWatchlist) {
			this.#watchlist = withoutEntry(this.#watchlist, key);
			this.#write('watchlist', [key]);
			return;
		}
		const { entries, keys } = withChanges(
			this.#watchlist,
			[{ title: { kind: title.kind, id: title.id }, addedAt: now(this.#clock) }],
			WATCHLIST_RULES
		);
		this.#watchlist = entries;
		this.#write('watchlist', keys);
	}

	/**
	 * Replaces the watch progress and the watchlist with `contents` (a restore), on the device too
	 * and in one transaction, replacing entries that couldn't be read. Beyond the bounds, the
	 * oldest entries are dropped.
	 */
	replace(contents: Pick<LibraryContents, 'progress' | 'watchlist'>): void {
		this.#progress = withChanges(
			noEntries<ProgressEntry>(),
			contents.progress,
			PROGRESS_RULES
		).entries;
		this.#watchlist = withChanges(
			noEntries<WatchlistEntry>(),
			contents.watchlist,
			WATCHLIST_RULES
		).entries;
		this.#changed();
		const store = this.#store;
		if (store === undefined) return;
		if (!mayWrite(this.storage)) this.storage = { kind: 'saving' };
		this.#writes = this.#writes.then(async () => {
			const replaced = await store.replaceEntries(
				changeOf(this.#progress, this.#progress.keys(), PROGRESS_FORMAT).put,
				changeOf(this.#watchlist, this.#watchlist.keys(), WATCHLIST_FORMAT).put
			);
			// A failed replacement is stored again by the next write: clearing, then everything.
			this.#clearPending = !replaced.ok;
			this.#unsaved.progress.clear();
			this.#unsaved.watchlist.clear();
			this.#settle(replaced);
		});
	}

	/**
	 * Empties the watch progress and the watchlist, on the device too, replacing entries that
	 * couldn't be read.
	 */
	clear(): void {
		this.#progress = noEntries();
		this.#watchlist = noEntries();
		this.#changed();
		const store = this.#store;
		if (store === undefined) return;
		if (!mayWrite(this.storage)) this.storage = { kind: 'saving' };
		this.#writes = this.#writes.then(async () => {
			this.#clearPending = true;
			this.#unsaved.progress.clear();
			this.#unsaved.watchlist.clear();
			this.#settle(await this.#flush(store));
		});
	}

	/**
	 * Reads the stored entries again after storage failed reading them, and saves again once it
	 * succeeds. Changes made meanwhile give way to the stored entries.
	 */
	async readAgain(): Promise<void> {
		const store = this.#store;
		const storage = this.storage;
		if (store === undefined || storage.kind !== 'unread') return;
		const entries = await loadAll(store);
		// Clearing meanwhile has replaced the stored entries: they are no longer what was read.
		if (this.storage === storage) this.#receive(entries);
	}

	/** Applies the entries read; any store not read stops saving. */
	#receive({ progress, watchlist }: StoredEntries): void {
		if (progress.kind === 'entries') this.#progress = progress.entries;
		if (watchlist.kind === 'entries') this.#watchlist = watchlist.entries;
		if (progress.kind === 'unreadable') this.storage = progress;
		else if (watchlist.kind === 'unreadable') this.storage = watchlist;
		else if (progress.kind === 'storageError' || watchlist.kind === 'storageError') {
			this.storage = { kind: 'unread' };
		} else this.storage = { kind: 'saving' };
	}

	#putProgress(changed: readonly ProgressEntry[]): void {
		if (changed.length === 0) return;
		const { entries, keys } = withChanges(this.#progress, changed, PROGRESS_RULES);
		this.#progress = entries;
		this.#write('progress', keys);
	}

	/** Stores the entries at `keys` of `store` as they are in memory when the write runs. */
	#write(store: EntryStore, keys: readonly string[]): void {
		this.#changed();
		const database = this.#store;
		if (database === undefined || !mayWrite(this.storage)) return;
		this.#writes = this.#writes.then(async () => {
			for (const key of keys) this.#unsaved[store].add(key);
			this.#settle(await this.#flush(database));
		});
	}

	/**
	 * Clears the stored entries when a clear is pending, then writes every unsaved entry from
	 * memory; what succeeds is no longer unsaved, so a failed write is stored with the next one.
	 */
	async #flush(database: LibraryStore): Promise<Result<undefined, StorageError>> {
		if (this.#clearPending) {
			const cleared = await database.clearEntries();
			if (!cleared.ok) return cleared;
			this.#clearPending = false;
			// The device no longer holds anything: whatever memory holds is unsaved.
			for (const key of this.#progress.keys()) this.#unsaved.progress.add(key);
			for (const key of this.#watchlist.keys()) this.#unsaved.watchlist.add(key);
		}
		const stores = [
			{
				name: 'progress',
				change: changeOf(this.#progress, this.#unsaved.progress, PROGRESS_FORMAT)
			},
			{
				name: 'watchlist',
				change: changeOf(this.#watchlist, this.#unsaved.watchlist, WATCHLIST_FORMAT)
			}
		] as const;
		for (const { name, change } of stores) {
			if (change.put.length === 0 && change.delete.length === 0) continue;
			const written = await database.changeEntries(name, change);
			if (!written.ok) return written;
			this.#unsaved[name].clear();
		}
		return success(undefined);
	}

	#changed(): void {
		for (const listener of this.#listeners) listener();
	}

	/** Records how a write went, unless the stored entries may no longer be written meanwhile. */
	#settle(written: Result<undefined, StorageError>): void {
		if (!mayWrite(this.storage)) return;
		this.storage = written.ok ? { kind: 'saving' } : { kind: 'failing', error: written.error };
	}
}

/** Provides the app's {@link LibraryState} through context. */
export const [getLibrary, setLibrary] = createContext<LibraryState>();
