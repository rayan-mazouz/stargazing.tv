/**
 * What the whole app shares, created once by the root layout's `load` function before any page
 * loads: the settings (read from the device first, so the content filters apply from the first
 * request), the catalog client, and the navigation's signal. Child `load` functions read them with
 * `await parent()`; components read the settings through context.
 * @module
 */

import { PUBLIC_TMDB_API_KEY } from '$app/env/public';
import { CatalogClient } from '#lib/catalog/catalog-client.ts';
import { regionFromLocales } from '#lib/catalog/region.ts';
import { systemClock } from '#lib/clock.ts';
import { SettingsState } from '#lib/library/settings-state.svelte.ts';
import { NavigationSignal } from './navigation-signal.ts';

/** The app's shared services. */
export interface AppServices {
	readonly settings: SettingsState;
	readonly catalog: CatalogClient;
	readonly navigation: NavigationSignal;
}

/** Creates the app's services, reading the settings from the device. */
export async function createAppServices(): Promise<AppServices> {
	const settings = await SettingsState.open();
	const catalog = new CatalogClient({
		apiKey: PUBLIC_TMDB_API_KEY,
		region: regionFromLocales(navigator.languages),
		timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		clock: systemClock,
		contentFilters: () => settings.contentFilters
	});
	return { settings, catalog, navigation: new NavigationSignal() };
}
