/**
 * Opening an IndexedDB database through `idb`, for the library's and the downloads' databases.
 * Opening never throws and never hangs: IndexedDB missing, `indexedDB.open` throwing (a disabled
 * or blocked profile), an open request that fails or whose upgrade aborts, or an open blocked past
 * {@link OPEN_TIMEOUT_MS} are all `unavailable`, so the app goes on without storage instead of a
 * blank screen (AGENTS.md, Library).
 * @module
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { failure, success, type Result } from '#lib/result.ts';
import type { StorageError } from './library-database.ts';

/**
 * How long opening a database may take. Opening waits while another connection blocks an
 * upgrade; past this, the app goes on without storage instead of a blank screen.
 */
export const OPEN_TIMEOUT_MS = 3000;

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

/** Opens the database `name` at `version`, `upgrade` creating its stores on first use. */
export async function openDatabase<Schema extends DBSchema>(
	name: string,
	version: number,
	upgrade: (database: IDBPDatabase<Schema>) => void
): Promise<Result<IDBPDatabase<Schema>, StorageError>> {
	if (typeof indexedDB === 'undefined') return failure({ kind: 'unavailable' });
	try {
		const opening = openDB<Schema>(name, version, {
			upgrade(database, _oldVersion, _newVersion, transaction) {
				// An aborted upgrade rejects the open request, which reports it; its transaction's
				// `done` rejects too, and would otherwise be an unhandled rejection.
				transaction.done.catch(() => undefined);
				try {
					upgrade(database);
				} catch {
					// A store that can't be created fails the open instead of escaping the event handler.
					try {
						transaction.abort();
					} catch {
						// `InvalidStateError`: the browser already aborted the upgrade, which fails the open.
					}
				}
			}
		});
		const database = await withinTimeout(opening);
		if (database !== undefined) return success(database);
		// Close the connection should it open after all, so it never blocks another one.
		opening.then(
			(late) => {
				late.close();
			},
			() => undefined
		);
		return failure({ kind: 'unavailable' });
	} catch {
		// `indexedDB.open` throws on a disabled or blocked profile, and the request fails on a
		// corrupted one or when its upgrade aborts.
		return failure({ kind: 'unavailable' });
	}
}
