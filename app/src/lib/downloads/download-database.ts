/**
 * The downloads database: the list of downloads, one record per download, in IndexedDB through
 * `idb`. Apart from the library's database: downloads belong to this device and never go into a
 * backup. Every failure (no IndexedDB, a blocked or corrupted profile, a full disk) is returned as
 * a `StorageError`, never thrown: downloads then last until the app closes. Records are `unknown`
 * here; `stored-download.ts` validates them.
 * @module
 */

import type { DBSchema, IDBPDatabase } from 'idb';
import type { StorageError } from '#lib/library/library-database.ts';
import { openDatabase } from '#lib/library/open-database.ts';
import { failure, success, type Result } from '#lib/result.ts';

/** The database's name, the same in every environment (each shell has its own origin). */
export const DOWNLOADS_DATABASE_NAME = 'stargazing-downloads';

const DATABASE_VERSION = 1;

interface DownloadsSchema extends DBSchema {
	downloads: { key: string; value: unknown };
}

function storageError(error: unknown): StorageError {
	return error instanceof DOMException && error.name === 'QuotaExceededError'
		? { kind: 'full' }
		: { kind: 'failed' };
}

/** An open downloads database. */
export class DownloadDatabase {
	readonly #database: IDBPDatabase<DownloadsSchema>;

	private constructor(database: IDBPDatabase<DownloadsSchema>) {
		this.#database = database;
	}

	/**
	 * Opens the database, creating its store on first use.
	 *
	 * @param onLateConnection Called when it opens after the app went on without it.
	 */
	static async open(onLateConnection: () => void): Promise<Result<DownloadDatabase, StorageError>> {
		const opened = await openDatabase<DownloadsSchema>(
			DOWNLOADS_DATABASE_NAME,
			DATABASE_VERSION,
			(database) => {
				database.createObjectStore('downloads');
			},
			onLateConnection
		);
		return opened.ok ? success(new DownloadDatabase(opened.value)) : opened;
	}

	/** Every record, by key. */
	async readAll(): Promise<Result<ReadonlyMap<string, unknown>, StorageError>> {
		try {
			const transaction = this.#database.transaction('downloads');
			const [keys, records] = await Promise.all([
				transaction.store.getAllKeys(),
				transaction.store.getAll(),
				transaction.done
			]);
			return success(new Map(keys.map((key, index) => [key, records[index]])));
		} catch (error) {
			return failure(storageError(error));
		}
	}

	/** Writes `record` at `key`. */
	async write(key: string, record: unknown): Promise<Result<undefined, StorageError>> {
		try {
			await this.#database.put('downloads', record, key);
			return success(undefined);
		} catch (error) {
			return failure(storageError(error));
		}
	}

	/** Deletes the records at `keys`. */
	async delete(keys: readonly string[]): Promise<Result<undefined, StorageError>> {
		try {
			const transaction = this.#database.transaction('downloads', 'readwrite');
			await Promise.all([...keys.map((key) => transaction.store.delete(key)), transaction.done]);
			return success(undefined);
		} catch (error) {
			return failure(storageError(error));
		}
	}
}
