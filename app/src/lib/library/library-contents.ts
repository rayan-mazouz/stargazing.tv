/**
 * The library as a whole (the watch progress, the watchlist and the settings), its bounds, and the
 * merge rule a restore with "merge" applies (AGENTS.md, Library): for each progress entry, the one
 * changed later wins, the larger position on a tie; the watchlist is the union of both, each title
 * keeping the earlier date it was added; the settings come from the backup. The device settings
 * aren't part of the library: they belong to one installation and are never merged.
 * @module
 */

import type { Settings } from './settings.ts';
import { compareTimestamps, type Timestamp } from './timestamp.ts';
import {
	MAXIMUM_PROGRESS_ENTRIES,
	progressKey,
	titleKey,
	type ProgressEntry
} from './watch-progress.ts';
import { MAXIMUM_WATCHLIST_ENTRIES, type WatchlistEntry } from './watchlist.ts';

/** Everything the library holds. */
export interface LibraryContents {
	readonly progress: readonly ProgressEntry[];
	readonly watchlist: readonly WatchlistEntry[];
	readonly settings: Settings;
}

/**
 * The entries to drop so that at most `maximum` remain: the oldest by `time`, the first given
 * first among equal times.
 */
export function oldestBeyond<Entry>(
	entries: readonly Entry[],
	maximum: number,
	time: (entry: Entry) => Timestamp
): readonly Entry[] {
	if (entries.length <= maximum) return [];
	const oldestFirst = entries.toSorted((first, second) =>
		compareTimestamps(time(first), time(second))
	);
	return oldestFirst.slice(0, entries.length - maximum);
}

/** `entries` without the oldest beyond `maximum`, in their order. */
function bounded<Entry>(
	entries: readonly Entry[],
	maximum: number,
	time: (entry: Entry) => Timestamp
): readonly Entry[] {
	const dropped = new Set(oldestBeyond(entries, maximum, time));
	return dropped.size === 0 ? entries : entries.filter((entry) => !dropped.has(entry));
}

/** Of two entries of the same movie or episode, the one the merge keeps. */
export function laterProgress(first: ProgressEntry, second: ProgressEntry): ProgressEntry {
	const order = compareTimestamps(first.changedAt, second.changedAt);
	if (order !== 0) return order > 0 ? first : second;
	return second.position > first.position ? second : first;
}

/** Merges two lists of progress entries, one entry per movie or episode. */
export function mergeProgress(
	current: readonly ProgressEntry[],
	backup: readonly ProgressEntry[]
): readonly ProgressEntry[] {
	const merged = new Map(current.map((entry) => [progressKey(entry.media), entry]));
	for (const entry of backup) {
		const key = progressKey(entry.media);
		const existing = merged.get(key);
		merged.set(key, existing === undefined ? entry : laterProgress(existing, entry));
	}
	return bounded([...merged.values()], MAXIMUM_PROGRESS_ENTRIES, (entry) => entry.changedAt);
}

/** Merges two watchlists: every title of either, added at the earlier of its dates. */
export function mergeWatchlist(
	current: readonly WatchlistEntry[],
	backup: readonly WatchlistEntry[]
): readonly WatchlistEntry[] {
	const merged = new Map(current.map((entry) => [titleKey(entry.title), entry]));
	for (const entry of backup) {
		const key = titleKey(entry.title);
		const existing = merged.get(key);
		if (existing === undefined || compareTimestamps(entry.addedAt, existing.addedAt) < 0) {
			merged.set(key, entry);
		}
	}
	return bounded([...merged.values()], MAXIMUM_WATCHLIST_ENTRIES, (entry) => entry.addedAt);
}

/** The library a restore with "merge" makes of the `current` one and a `backup`. */
export function mergeLibraries(current: LibraryContents, backup: LibraryContents): LibraryContents {
	return {
		progress: mergeProgress(current.progress, backup.progress),
		watchlist: mergeWatchlist(current.watchlist, backup.watchlist),
		settings: backup.settings
	};
}
