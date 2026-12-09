/**
 * The downloads database: the list of downloads, one record per download, in IndexedDB through
 * `idb`. Apart from the library's database: downloads belong to this device and never go into a
 * backup. Every failure (no IndexedDB, a blocked or corrupted profile, a full disk) is returned as
 * a `StorageError`, never thrown: downloads then last until the app closes. Records are `unknown`
 * here; `stored-download.ts` validates them.
 * @module
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { OPEN_TIMEOUT_MS, type StorageError } from '#lib/library/library-database.ts';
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

	/** Opens the database, creating its store on first use. */
	static async open(): Promise<Result<DownloadDatabase, StorageError>> {
		if (typeof indexedDB === 'undefined') return failure({ kind: 'unavailable' });
		const opening = openDB<DownloadsSchema>(DOWNLOADS_DATABASE_NAME, DATABASE_VERSION, {
			upgrade(database) {
				database.createObjectStore('downloads');
			}
		});
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<undefined>((resolve) => {
			timer = setTimeout(() => {
				resolve(undefined);
			}, OPEN_TIMEOUT_MS);
		});
		try {
			const database = await Promise.race([opening, timeout]);
			if (database !== undefined) return success(new DownloadDatabase(database));
			// Close the connection should it open after all, so it never blocks another one.
			opening.then(
				(late) => {
					late.close();
				},
				() => undefined
			);
			return failure({ kind: 'unavailable' });
		} catch {
			return failure({ kind: 'unavailable' });
		} finally {
			clearTimeout(timer);
		}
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
