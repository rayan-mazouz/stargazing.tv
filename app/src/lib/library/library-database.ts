/**
 * The library's IndexedDB database, through `idb`: opening it, and reading and writing one record
 * by key. Every failure (no IndexedDB, a blocked or corrupted profile, a full disk) is returned
 * as a {@link StorageError}, never thrown, so the app stays usable without storage (AGENTS.md,
 * Library). Records are `unknown` here: each one's owner validates what it reads.
 * @module
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { failure, success, type Result } from '#lib/result.ts';

/** The database's name, the same in every environment (each shell has its own origin). */
export const LIBRARY_DATABASE_NAME = 'stargazing';

/** The database's schema version: its object stores. */
const DATABASE_VERSION = 1;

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

/** The keys of the `settings` store's records. */
export type SettingsRecordKey = 'settings' | 'device';

interface LibrarySchema extends DBSchema {
	settings: { key: SettingsRecordKey; value: unknown };
}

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
				if (!database.objectStoreNames.contains('settings')) {
					database.createObjectStore('settings');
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
}
