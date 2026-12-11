/**
 * The library's IndexedDB database, through `idb`: opening it, reading and writing the settings'
 * records by key, and reading and changing the entries of the watch progress and the watchlist,
 * many at once in one transaction, so a change is stored whole or not at all. A write is issued and
 * committed at once, so a change is on the device as soon as the browser allows. Every failure (no
 * IndexedDB, a blocked or corrupted profile, a full disk) is returned as a {@link StorageError},
 * never thrown, so the app stays usable without storage (AGENTS.md, Library). Records are `unknown` here: each one's owner validates what it reads.
 * @module
 */

import type { DBSchema, IDBPDatabase, IDBPTransaction, StoreNames } from 'idb';
import { failure, success, type Result } from '#lib/result.ts';
import { openDatabase } from './open-database.ts';

/** The database's name, the same in every environment (each shell has its own origin). */
export const LIBRARY_DATABASE_NAME = 'stargazing';

/** The database's schema version: its object stores. */
const DATABASE_VERSION = 2;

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

/** A record of the `settings` store: its key, and its record, unvalidated. */
export interface SettingsRecord {
	readonly key: SettingsRecordKey;
	readonly record: unknown;
}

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

/**
 * A write to the watch progress and the watchlist: whether both are emptied first, then the change
 * to each.
 */
export interface EntriesWrite {
	readonly clear: boolean;
	readonly progress: EntryChange;
	readonly watchlist: EntryChange;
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

/** An open library database. */
export class LibraryDatabase {
	readonly #database: IDBPDatabase<LibrarySchema>;

	private constructor(database: IDBPDatabase<LibrarySchema>) {
		this.#database = database;
	}

	/**
	 * Opens the database, creating its stores on first use.
	 *
	 * @param onLateConnection Called when it opens after the app went on without it.
	 */
	static async open(onLateConnection: () => void): Promise<Result<LibraryDatabase, StorageError>> {
		const opened = await openDatabase<LibrarySchema>(
			LIBRARY_DATABASE_NAME,
			DATABASE_VERSION,
			(database) => {
				for (const store of STORES) {
					if (!database.objectStoreNames.contains(store)) database.createObjectStore(store);
				}
			},
			onLateConnection
		);
		return opened.ok ? success(new LibraryDatabase(opened.value)) : opened;
	}

	/** The record at `key` of the `settings` store, `undefined` when there is none. */
	async readSettings(key: SettingsRecordKey): Promise<Result<unknown, StorageError>> {
		try {
			return success(await this.#database.get('settings', key));
		} catch (error) {
			return failure(storageError(error));
		}
	}

	/** Writes each of `records` in the `settings` store, in one transaction. */
	writeSettings(records: readonly SettingsRecord[]): Promise<Result<undefined, StorageError>> {
		return this.#write(['settings'], (transaction, requests) => {
			const store = transaction.objectStore('settings');
			for (const { key, record } of records) requests.push(store.put(record, key));
		});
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

	/**
	 * Writes `write` to the watch progress and the watchlist in one transaction: all of it, or
	 * nothing.
	 */
	writeEntries(write: EntriesWrite): Promise<Result<undefined, StorageError>> {
		return this.#write(['progress', 'watchlist'], (transaction, requests) => {
			for (const name of ['progress', 'watchlist'] as const) {
				const store = transaction.objectStore(name);
				const change = write[name];
				if (write.clear) requests.push(store.clear());
				for (const entry of change.put) requests.push(store.put(entry.record, entry.key));
				for (const key of change.delete) requests.push(store.delete(key));
			}
		});
	}

	/**
	 * Runs `issue` in a new read-write transaction over `stores`, then commits it at once, before
	 * anything else runs: a write starts in the same task as the change that asks for it and is
	 * committed as soon as its requests are issued, so closing the app or loading another page right
	 * after a change keeps it. A request that can't be issued (a record that can't be cloned) aborts
	 * the whole transaction.
	 */
	async #write<Names extends readonly StoreNames<LibrarySchema>[]>(
		stores: Names,
		issue: (
			transaction: IDBPTransaction<LibrarySchema, Names, 'readwrite'>,
			requests: Promise<unknown>[]
		) => void
	): Promise<Result<undefined, StorageError>> {
		let transaction: IDBPTransaction<LibrarySchema, Names, 'readwrite'>;
		try {
			transaction = this.#database.transaction(stores, 'readwrite');
		} catch (error) {
			return failure(storageError(error));
		}
		const requests: Promise<unknown>[] = [transaction.done];
		let issueFailure: StorageError | undefined;
		try {
			issue(transaction, requests);
			transaction.commit();
		} catch (error) {
			issueFailure = storageError(error);
			try {
				transaction.abort();
			} catch {
				// `InvalidStateError`: the transaction has already finished, aborted.
			}
		}
		try {
			await Promise.all(requests);
		} catch (error) {
			return failure(issueFailure ?? storageError(error));
		}
		return issueFailure === undefined ? success(undefined) : failure(issueFailure);
	}
}
