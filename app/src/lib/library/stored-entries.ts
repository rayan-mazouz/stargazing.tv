/**
 * The library's entries by key, as the library state holds them: immutable maps, replaced on each
 * change. Reading them from their stored records (each validated, and kept under its own key
 * only), changing them within their bound, and what to write and delete to store them.
 * @module
 */

import { failure, success, type Result } from '#lib/result.ts';
import { oldestBeyond } from './library-contents.ts';
import type { EntryChange, StoredEntry } from './library-database.ts';
import {
	readStoredRecord,
	storedRecord,
	type RecordFormat,
	type StoredDataError
} from './stored-record.ts';
import type { Timestamp } from './timestamp.ts';

/** Entries by their key. */
export type Entries<Entry> = ReadonlyMap<string, Entry>;

/** How the entries of one kind are kept. */
export interface EntryRules<Entry> {
	readonly format: RecordFormat<Entry>;
	/** The entry's key: one entry per key. */
	readonly keyOf: (entry: Entry) => string;
	/** The most entries kept. */
	readonly maximum: number;
	/** When the entry changed, or was added: the oldest are dropped first. */
	readonly time: (entry: Entry) => Timestamp;
}

/** No entries. */
export function noEntries<Entry>(): Entries<Entry> {
	return new Map();
}

/** The entries `stored` holds, or why one of them can't be read. */
export function readEntries<Entry>(
	stored: readonly StoredEntry[],
	rules: EntryRules<Entry>
): Result<Entries<Entry>, StoredDataError> {
	const entries = new Map<string, Entry>();
	for (const { key, record } of stored) {
		const read = readStoredRecord(rules.format, record);
		if (!read.ok) return read;
		// An entry under another key than its own would be a second entry of the same video.
		if (rules.keyOf(read.value) !== key) return failure({ kind: 'invalid' });
		entries.set(key, read.value);
	}
	return success(entries);
}

/**
 * `entries` with `changed` set, and without the oldest beyond the maximum; and the keys whose
 * entry changed, the dropped ones included.
 */
export function withChanges<Entry>(
	entries: Entries<Entry>,
	changed: readonly Entry[],
	rules: EntryRules<Entry>
): { readonly entries: Entries<Entry>; readonly keys: readonly string[] } {
	const next = new Map(entries);
	for (const entry of changed) next.set(rules.keyOf(entry), entry);
	const dropped = oldestBeyond([...next.values()], rules.maximum, rules.time).map(rules.keyOf);
	for (const key of dropped) next.delete(key);
	return { entries: next, keys: [...changed.map(rules.keyOf), ...dropped] };
}

/**
 * What to store so that the entries at `keys` on the device are those of `entries`: each one
 * `entries` holds is written, each other one deleted.
 */
export function changeOf<Entry>(
	entries: Entries<Entry>,
	keys: Iterable<string>,
	format: RecordFormat<Entry>
): EntryChange {
	const put: StoredEntry[] = [];
	const deleted: string[] = [];
	for (const key of new Set(keys)) {
		const entry = entries.get(key);
		if (entry === undefined) deleted.push(key);
		else put.push({ key, record: storedRecord(format, entry) });
	}
	return { put, delete: deleted };
}

/** `entries` without the entry at `key`. */
export function withoutEntry<Entry>(entries: Entries<Entry>, key: string): Entries<Entry> {
	const next = new Map(entries);
	next.delete(key);
	return next;
}
