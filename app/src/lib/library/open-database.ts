/**
 * Opening an IndexedDB database through `idb`, for the library's and the downloads' databases.
 * Opening never throws and never hangs: IndexedDB missing, `indexedDB.open` throwing (a disabled
 * or blocked profile), an open request that fails or whose upgrade aborts, an open blocked by
 * another connection past {@link BLOCKED_TIMEOUT_MS}, or one still pending after
 * {@link OPEN_TIMEOUT_MS} are all `unavailable`, so the app goes on without storage instead of a
 * blank screen (AGENTS.md, Library).
 * @module
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { failure, success, type Result } from '#lib/result.ts';
import type { StorageError } from './library-database.ts';

/**
 * How long opening may stay blocked by another connection that keeps an older version open and
 * doesn't close: that never resolves on its own, so the app soon goes on without storage.
 */
export const BLOCKED_TIMEOUT_MS = 3000;

/**
 * How long opening may take at most. A healthy but slow device (a cheap TV recovering its database
 * after a power cut) can take seconds; the app shows its start-up loading state meanwhile.
 */
export const OPEN_TIMEOUT_MS = 15_000;

/**
 * Opens the database `name` at `version`, `upgrade` creating its stores on first use.
 *
 * @param onLateConnection Called when the database opens after the app went on without it: the
 *   connection is closed, so it never blocks another one, and reloading the app gets storage back.
 */
export async function openDatabase<Schema extends DBSchema>(
	name: string,
	version: number,
	upgrade: (database: IDBPDatabase<Schema>) => void,
	onLateConnection: () => void
): Promise<Result<IDBPDatabase<Schema>, StorageError>> {
	if (typeof indexedDB === 'undefined') return failure({ kind: 'unavailable' });
	let giveUp: () => void = () => undefined;
	const gaveUp = new Promise<undefined>((resolve) => {
		giveUp = () => {
			resolve(undefined);
		};
	});
	const openTimer = setTimeout(giveUp, OPEN_TIMEOUT_MS);
	let blockedTimer: ReturnType<typeof setTimeout> | undefined;
	try {
		const opening = openDB<Schema>(name, version, {
			blocked() {
				clearTimeout(blockedTimer);
				blockedTimer = setTimeout(giveUp, BLOCKED_TIMEOUT_MS);
			},
			upgrade(database, _oldVersion, _newVersion, transaction) {
				// The upgrade runs once nothing blocks it any more.
				clearTimeout(blockedTimer);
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
		const database = await Promise.race([opening, gaveUp]);
		if (database !== undefined) return success(database);
		opening.then(
			(late) => {
				late.close();
				onLateConnection();
			},
			() => undefined
		);
		return failure({ kind: 'unavailable' });
	} catch {
		// `indexedDB.open` throws on a disabled or blocked profile, and the request fails on a
		// corrupted one or when its upgrade aborts.
		return failure({ kind: 'unavailable' });
	} finally {
		clearTimeout(openTimer);
		clearTimeout(blockedTimer);
	}
}
