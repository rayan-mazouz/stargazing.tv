/**
 * The library's IndexedDB database, through `idb`: opening it, reading and writing the settings'
 * records by key, and reading and changing the entries of the watch progress and the watchlist,
 * many at once in one transaction, so a change is stored whole or not at all. Every failure (no IndexedDB, a blocked or corrupted profile, a full disk) is returned
 * as a {@link StorageError}, never thrown, so the app stays usable without storage (AGENTS.md,
 * Library). Records are `unknown` here: each one's owner validates what it reads.
 * @module
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { failure, success, type Result } from '#lib/result.ts';

/** The database's name, the same in every environment (each shell has its own origin). */
export const LIBRARY_DATABASE_NAME = 'stargazing';

/** The database's schema version: its object stores. */
const DATABASE_VERSION = 2;

/**
 * How long opening the database may take. Opening waits while another connection blocks an
 * upgrade; past this, the app goes on without storage instead of a blank screen.
 */
export const OPEN_TIMEOUT_MS = 3000;

/** Why storage failed. */
export type StorageError =
	/** IndexedDB is missing, blocked, or the database couldn't be opened. */
	| { readonly kind: 'unavailable' }
	/** The device refused to store more (`QuotaExceededError`). */
	| { readonly kind: 'full' }
	/** A read or write failed for another reason. */
	| { readonly kind: 'failed' };

/**
 * The keys of the `settings` store's records: the library's settings, the device settings, and
 * the device's backup settings.
 */
export type SettingsRecordKey = 'settings' | 'device' | 'backups';

/** The stores holding one record per entry: watch progress, and the watchlist. */
export type EntryStore = 'progress' | 'watchlist';

/** A stored entry: its key in its store, and its record, unvalidated. */
export interface StoredEntry {
	readonly key: string;
	readonly record: unknown;
}

/** A change to one entry store: the entries to write, and the keys to delete. */
export interface EntryChange {
	readonly put: readonly StoredEntry[];
	readonly delete: readonly string[];
}

interface LibrarySchema extends DBSchema {
	settings: { key: SettingsRecordKey; value: unknown };
	progress: { key: string; value: unknown };
	watchlist: { key: string; value: unknown };
}

const STORES = ['settings', 'progress', 'watchlist'] as const;

function storageError(error: unknown): StorageError {
	return error instanceof DOMException && error.name === 'QuotaExceededError'
		? { kind: 'full' }
		: { kind: 'failed' };
}

/** `opening`'s database, or `undefined` when it takes longer than {@link OPEN_TIMEOUT_MS}. */
async function withinTimeout<Database>(opening: Promise<Database>): Promise<Database | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<undefined>((resolve) => {
		timer = setTimeout(() => {
			resolve(undefined);
		}, OPEN_TIMEOUT_MS);
	});
	try {
		return await Promise.race([opening, timeout]);
	} finally {
		clearTimeout(timer);
	}
}

/** An open library database. */
export class LibraryDatabase {
	readonly #database: IDBPDatabase<LibrarySchema>;

	private constructor(database: IDBPDatabase<LibrarySchema>) {
		this.#database = database;
	}

	/** Opens the database, creating its stores on first use. */
	static async open(): Promise<Result<LibraryDatabase, StorageError>> {
		if (typeof indexedDB === 'undefined') return failure({ kind: 'unavailable' });
		const opening = openDB<LibrarySchema>(LIBRARY_DATABASE_NAME, DATABASE_VERSION, {
			upgrade(database) {
				for (const store of STORES) {
					if (!database.objectStoreNames.contains(store)) database.createObjectStore(store);
				}
			}
		});
		try {
			const database = await withinTimeout(opening);
			if (database === undefined) {
				// Close the connection should it open after all, so it never blocks another one.
				opening.then(
					(late) => {
						late.close();
					},
					() => undefined
				);
				return failure({ kind: 'unavailable' });
			}
			return success(new LibraryDatabase(database));
		} catch {
			// Opening fails on a disabled or corrupted profile: the app goes on without storage.
			return failure({ kind: 'unavailable' });
		}
	}

	/** The record at `key` of the `settings` store, `undefined` when there is none. */
	async readSettings(key: SettingsRecordKey): Promise<Result<unknown, StorageError>> {
		try {
			return success(await this.#database.get('settings', key));
		} catch (error) {
			return failure(storageError(error));
		}
	}

	/** Writes `record` at `key` of the `settings` store. */
	async writeSettings(
		key: SettingsRecordKey,
		record: unknown
	): Promise<Result<undefined, StorageError>> {
		try {
			await this.#database.put('settings', record, key);
			return success(undefined);
		} catch (error) {
			return failure(storageError(error));
		}
	}

	/** Every entry of `store`, in key order. */
	async readEntries(store: EntryStore): Promise<Result<readonly StoredEntry[], StorageError>> {
		try {
			const transaction = this.#database.transaction(store);
			const [keys, records] = await Promise.all([
				transaction.store.getAllKeys(),
				transaction.store.getAll(),
				transaction.done
			]);
			return success(keys.map((key, index) => ({ key, record: records[index] })));
		} catch (error) {
			return failure(storageError(error));
		}
	}

	/** Applies `change` to `store` in one transaction: all of it, or nothing. */
	async changeEntries(
		store: EntryStore,
		change: EntryChange
	): Promise<Result<undefined, StorageError>> {
		try {
			const transaction = this.#database.transaction(store, 'readwrite');
			const writes = [
				...change.put.map((entry) => transaction.store.put(entry.record, entry.key)),
				...change.delete.map((key) => transaction.store.delete(key))
			];
			await Promise.all([...writes, transaction.done]);
			return success(undefined);
		} catch (error) {
			return failure(storageError(error));
		}
	}

	/**
	 * Replaces every entry of the watch progress and the watchlist with `progress` and
	 * `watchlist`, in one transaction: all of it, or nothing.
	 */
	async replaceEntries(
		progress: readonly StoredEntry[],
		watchlist: readonly StoredEntry[]
	): Promise<Result<undefined, StorageError>> {
		try {
			const transaction = this.#database.transaction(['progress', 'watchlist'], 'readwrite');
			const progressStore = transaction.objectStore('progress');
			const watchlistStore = transaction.objectStore('watchlist');
			await Promise.all([
				progressStore.clear(),
				watchlistStore.clear(),
				...progress.map((entry) => progressStore.put(entry.record, entry.key)),
				...watchlist.map((entry) => watchlistStore.put(entry.record, entry.key)),
				transaction.done
			]);
			return success(undefined);
		} catch (error) {
			return failure(storageError(error));
		}
	}

	/** Deletes every entry of the watch progress and the watchlist, in one transaction. */
	async clearEntries(): Promise<Result<undefined, StorageError>> {
		try {
			const transaction = this.#database.transaction(['progress', 'watchlist'], 'readwrite');
			await Promise.all([
				transaction.objectStore('progress').clear(),
				transaction.objectStore('watchlist').clear(),
				transaction.done
			]);
			return success(undefined);
		} catch (error) {
			return failure(storageError(error));
		}
	}
}
