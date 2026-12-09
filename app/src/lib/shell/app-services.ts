/**
 * What the whole app shares, created once by the root layout's `load` function before any page
 * loads: the settings and the rest of the library (read from the device first, so the content
 * filters apply from the first request and the first page shows what was watched), the
 * downloads (whose interrupted ones start again), the catalog client, and the navigation's signal. Child `load` functions read them with
 * `await parent()`; components read the settings through context.
 * @module
 */

import { PUBLIC_TMDB_API_KEY } from '$app/env/public';
import { CatalogClient } from '#lib/catalog/catalog-client.ts';
import { systemClock } from '#lib/clock.ts';
import { DownloadDatabase } from '#lib/downloads/download-database.ts';
import { DownloadWorkerClient } from '#lib/downloads/download-worker-client.ts';
import { DownloadsState } from '#lib/downloads/downloads-state.svelte.ts';
import { LibraryDatabase } from '#lib/library/library-database.ts';
import { LibraryState } from '#lib/library/library-state.svelte.ts';
import { SettingsState } from '#lib/library/settings-state.svelte.ts';
import { shellDownloadFiles } from '#lib/platform/download-files.ts';
import { NavigationSignal } from './navigation-signal.ts';

/** The app's shared services. */
export interface AppServices {
	readonly settings: SettingsState;
	readonly library: LibraryState;
	readonly downloads: DownloadsState;
	readonly catalog: CatalogClient;
	readonly navigation: NavigationSignal;
}

/** Creates the app's services, reading the library from the device. */
export async function createAppServices(): Promise<AppServices> {
	const [database, downloadDatabase, files] = await Promise.all([
		LibraryDatabase.open(),
		DownloadDatabase.open(),
		shellDownloadFiles()
	]);
	const [settings, library, downloads] = await Promise.all([
		SettingsState.open(database),
		LibraryState.open(database),
		DownloadsState.open({ files, store: downloadDatabase, runner: new DownloadWorkerClient() })
	]);
	const catalog = new CatalogClient({
		apiKey: PUBLIC_TMDB_API_KEY,
		timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		clock: systemClock,
		contentFilters: () => settings.contentFilters
	});
	return { settings, library, downloads, catalog, navigation: new NavigationSignal() };
}
