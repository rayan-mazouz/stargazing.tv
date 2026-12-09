/**
 * An in-memory library database for the backup module's tests: the settings store's records and
 * the entry stores, as `LibraryDatabase` keeps them, with reads that fail on demand.
 * @module
 */

import { failure, success, type Result } from '#lib/result.ts';
import type {
	EntriesWrite,
	EntryStore,
	SettingsRecord,
	SettingsRecordKey,
	StorageError,
	StoredEntry
} from '../../library-database.ts';
import type { LibraryStore } from '../../library-state.svelte.ts';
import type { SettingsStore } from '../../settings-state.svelte.ts';

/** A library database in memory. */
export class MemoryDatabase implements SettingsStore, LibraryStore {
	readonly records = new Map<SettingsRecordKey, unknown>();
	readonly entries: Record<EntryStore, Map<string, unknown>> = {
		progress: new Map(),
		watchlist: new Map()
	};
	/** Whether reads fail. */
	failReads = false;

	readSettings(key: SettingsRecordKey): Promise<Result<unknown, StorageError>> {
		if (this.failReads) return Promise.resolve(failure({ kind: 'failed' }));
		return Promise.resolve(success(this.records.get(key)));
	}

	writeSettings(records: readonly SettingsRecord[]): Promise<Result<undefined, StorageError>> {
		for (const { key, record } of records) this.records.set(key, record);
		return Promise.resolve(success(undefined));
	}

	readEntries(store: EntryStore): Promise<Result<readonly StoredEntry[], StorageError>> {
		if (this.failReads) return Promise.resolve(failure({ kind: 'failed' }));
		return Promise.resolve(
			success([...this.entries[store]].map(([key, record]) => ({ key, record })))
		);
	}

	writeEntries(write: EntriesWrite): Promise<Result<undefined, StorageError>> {
		for (const store of ['progress', 'watchlist'] as const) {
			if (write.clear) this.entries[store].clear();
			for (const entry of write[store].put) this.entries[store].set(entry.key, entry.record);
			for (const key of write[store].delete) this.entries[store].delete(key);
		}
		return Promise.resolve(success(undefined));
	}
}
