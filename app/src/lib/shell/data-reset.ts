/**
 * The data reset a release can make, by the owner's decision: with {@link DATA_RESET} on, the
 * first start of each installation on this version drops its library database (watch progress,
 * watchlist, settings, device and backup settings) and what is kept in `localStorage` (the
 * theme), so everyone starts afresh and meets the welcome screen. The downloads list is kept,
 * since it tracks files on the device. The reset runs once per installation and version, marked
 * in `localStorage` with the version that made it. The release recipe's docs say when to turn the
 * flag on, and to turn it off again once the release is tagged.
 * @module
 */

import { version } from '$app/env';
import { LIBRARY_DATABASE_NAME } from '#lib/library/library-database.ts';

/**
 * Whether this version resets every installation's data on its first start: the flag to turn on
 * for a release that resets, and off again once it is tagged.
 */
export const DATA_RESET: { readonly enabled: boolean } = { enabled: false };

/** The `localStorage` key that holds the version whose reset this installation made. */
const RESET_KEY = 'stargazing-reset';

/** How long deleting the database may take before the app goes on (a blocked deletion). */
const DELETE_TIMEOUT_MS = 3000;

/** Deletes the database `name`, resolving once it is gone, failed, or {@link DELETE_TIMEOUT_MS} passed. */
function deleteDatabase(name: string): Promise<void> {
	return new Promise((resolve) => {
		const timer = setTimeout(resolve, DELETE_TIMEOUT_MS);
		const done = (): void => {
			clearTimeout(timer);
			resolve();
		};
		try {
			const request = indexedDB.deleteDatabase(name);
			request.onsuccess = done;
			request.onerror = done;
		} catch {
			done();
		}
	});
}

/**
 * Makes this version's reset, when {@link DATA_RESET} asks for one and this installation hasn't
 * made it yet. It is marked first: an installation whose `localStorage` can't keep the mark is
 * never reset, rather than at every start.
 */
export async function resetData(): Promise<void> {
	if (!DATA_RESET.enabled) return;
	try {
		if (localStorage.getItem(RESET_KEY) === version) return;
		localStorage.clear();
		localStorage.setItem(RESET_KEY, version);
		if (localStorage.getItem(RESET_KEY) !== version) return;
	} catch {
		return;
	}
	// A deletion still blocked after its timeout goes on in the background: IndexedDB queues the
	// library's opening behind it, so the app opens the database once it is gone.
	if (typeof indexedDB !== 'undefined') await deleteDatabase(LIBRARY_DATABASE_NAME);
}
