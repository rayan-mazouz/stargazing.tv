/**
 * Starting a page as an installation whose first start is done, in the end-to-end suites: the
 * welcome screen (`WelcomeScreen.svelte`) would otherwise cover every page of a fresh browser
 * profile. Before the app's first page loads, the library database gets the device settings of an
 * installation that has seen the welcome screen, and `localStorage` the mark of this version's data
 * reset (`data-reset.ts`), which would delete the database again. The first start's screen-border
 * check is done too, so a test's first key press reaches the page. Later page loads keep what the
 * test stored; a page whose storage was cleared meanwhile (Lighthouse clears it before each of its
 * runs) is seeded again.
 * @module
 */

import { readFileSync } from 'node:fs';
import type { BrowserContext, Page } from '@playwright/test';

/** The app's version, which marks the data reset as made. */
const VERSION =
	/"version":\s*"([^"]+)"/.exec(
		readFileSync(new URL('../package.json', import.meta.url), 'utf8')
	)?.[1] ?? '';

/**
 * Seeds `page`'s profile (or every page's of a context), before any of its pages loads, as an
 * installation already welcomed.
 */
export async function skipWelcome(page: Page | BrowserContext): Promise<void> {
	await page.addInitScript((version) => {
		if (localStorage.getItem('stargazing-e2e-welcomed') !== null) return;
		localStorage.setItem('stargazing-e2e-welcomed', '');
		localStorage.setItem('stargazing-reset', version);
		const request = indexedDB.open('stargazing', 2);
		request.onupgradeneeded = () => {
			for (const store of ['settings', 'progress', 'watchlist']) {
				if (!request.result.objectStoreNames.contains(store)) {
					request.result.createObjectStore(store);
				}
			}
		};
		request.onsuccess = () => {
			const database = request.result;
			const transaction = database.transaction('settings', 'readwrite');
			transaction.objectStore('settings').put(
				{
					format: 'stargazing.device-settings',
					version: 0,
					value: {
						visualEffectsReducedByWatch: false,
						screenBorder: { top: 0, right: 0, bottom: 0, left: 0 },
						screenBorderChecked: true,
						welcomed: true,
						volume: 1,
						muted: false
					}
				},
				'device'
			);
			transaction.oncomplete = () => {
				database.close();
			};
		};
	}, VERSION);
}
