/**
 * Reading the library's IndexedDB database through the page, in the end-to-end suites: a test
 * waits until a change the interface already shows is stored before it loads another page, since
 * a page load aborts a write the browser hasn't committed yet.
 * @module
 */

import { expect, type Page } from '@playwright/test';

/** The library database's name (`library-database.ts`). */
const LIBRARY_DATABASE_NAME = 'stargazing';

/** The record stored under `key` in `store` of the library database, `undefined` when none is. */
function storedRecord(page: Page, store: 'progress' | 'watchlist', key: string): Promise<unknown> {
	return page.evaluate(
		async ({ name, store, key }) => {
			const database = await new Promise<IDBDatabase>((resolve, reject) => {
				const request = indexedDB.open(name);
				request.onsuccess = () => {
					resolve(request.result);
				};
				request.onerror = () => {
					reject(new Error(`Opening the library database failed: ${String(request.error)}`));
				};
			});
			try {
				return await new Promise<unknown>((resolve, reject) => {
					const request = database.transaction(store).objectStore(store).get(key);
					request.onsuccess = () => {
						resolve(request.result);
					};
					request.onerror = () => {
						reject(new Error(`Reading ${store} failed: ${String(request.error)}`));
					};
				});
			} finally {
				database.close();
			}
		},
		{ name: LIBRARY_DATABASE_NAME, store, key }
	);
}

/**
 * Waits until the entry under `key` in `store` is stored with a value matching `value` (the
 * record's envelope is `stored-record.ts`'s).
 */
export async function waitUntilStored(
	page: Page,
	store: 'progress' | 'watchlist',
	key: string,
	value: Record<string, unknown>
): Promise<void> {
	await expect.poll(() => storedRecord(page, store, key)).toMatchObject({ value });
}
