/**
 * What the whole app shares, created once by the root layout's `load` function before any page
 * loads: the settings and the rest of the library (read from the device first, so the content
 * filters apply from the first request, the first page shows what was watched, and every message
 * is in the settings' language), the
 * downloads (whose interrupted ones start again), the backups (their scheduler; writing and
 * restoring load on demand), whether storage came back after the app went on without it, the
 * catalog client, the search's understanding of queries (its model loads on the first search), the navigation's signal, the updates (which start checking once the root
 * layout attaches them), whom a movie or episode loads for (a room's, or the user's own), and which
 * navigations to the player's pages are the user's choice.
 * Child `load` functions read them with
 * `await parent()`; components read the settings through context.
 * @module
 */

import { PUBLIC_TMDB_API_KEY } from '$app/env/public';
import { CatalogClient } from '#lib/catalog/catalog-client.ts';
import { systemClock } from '#lib/clock.ts';
import { DownloadDatabase } from '#lib/downloads/download-database.ts';
import { DownloadWorkerClient } from '#lib/downloads/download-worker-client.ts';
import { DownloadsState } from '#lib/downloads/downloads-state.svelte.ts';
import { followLanguage } from '#lib/i18n/app-language.ts';
import { BackupSettingsState } from '#lib/library/backup/backup-settings-state.svelte.ts';
import { Backups } from '#lib/library/backup/backups.svelte.ts';
import { LibraryDatabase } from '#lib/library/library-database.ts';
import { resetData } from './data-reset.ts';
import { LibraryState } from '#lib/library/library-state.svelte.ts';
import { SettingsState } from '#lib/library/settings-state.svelte.ts';
import { StorageRecovery } from '#lib/library/storage-recovery.svelte.ts';
import { shellDownloadFiles } from '#lib/platform/download-files.ts';
import { WatchChoices } from '#lib/player/watch-choice.ts';
import { SearchUnderstanding } from '#lib/search/understanding/search-understanding.ts';
import { RoomAudience } from '#lib/together/room-audience.ts';
import { findUpdateShell } from '#lib/updates/update-shells.ts';
import { UpdateState } from '#lib/updates/update-state.svelte.ts';
import { NavigationSignal } from './navigation-signal.ts';

/** The app's shared services. */
export interface AppServices {
	readonly settings: SettingsState;
	readonly library: LibraryState;
	readonly downloads: DownloadsState;
	readonly backups: Backups;
	readonly storageRecovery: StorageRecovery;
	readonly catalog: CatalogClient;
	readonly searchUnderstanding: SearchUnderstanding;
	readonly navigation: NavigationSignal;
	readonly updates: UpdateState;
	readonly roomAudience: RoomAudience;
	readonly watchChoices: WatchChoices;
}

/** Creates the app's services, reading the library from the device. */
export async function createAppServices(): Promise<AppServices> {
	await resetData();
	const storageRecovery = new StorageRecovery();
	const [database, downloadDatabase, files] = await Promise.all([
		LibraryDatabase.open(storageRecovery.markRecoverable),
		DownloadDatabase.open(storageRecovery.markRecoverable),
		shellDownloadFiles()
	]);
	const [settings, library, backupSettings, downloads] = await Promise.all([
		SettingsState.open(database, navigator.languages),
		LibraryState.open(database),
		BackupSettingsState.open(database),
		DownloadsState.open({ files, store: downloadDatabase, runner: new DownloadWorkerClient() })
	]);
	followLanguage(settings);
	const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	const catalog = new CatalogClient({
		apiKey: PUBLIC_TMDB_API_KEY,
		timeZone,
		clock: systemClock,
		contentFilters: () => settings.contentFilters
	});
	const backups = new Backups({
		backupSettings,
		library,
		settings,
		clock: systemClock,
		timeZone,
		loadRunBackup: async () => (await import('#lib/library/backup/backup-run.ts')).runBackup,
		findEarlierBackup: async (thisDevice) =>
			(await import('#lib/library/backup/restore-offer.ts')).findEarlierBackup(thisDevice)
	});
	// On a first launch, a backup an earlier install left may be waiting.
	void backups.lookForEarlierBackups();
	const updates = new UpdateState(findUpdateShell, () => settings.installUpdatesAutomatically);
	return {
		settings,
		library,
		downloads,
		backups,
		storageRecovery,
		catalog,
		searchUnderstanding: new SearchUnderstanding(),
		navigation: new NavigationSignal(),
		updates,
		roomAudience: new RoomAudience(),
		watchChoices: new WatchChoices()
	};
}
