/**
 * The catalog context of a `load` function: SvelteKit's `fetch` and the current navigation's
 * signal, so a page's requests stop as soon as the user navigates elsewhere.
 * @module
 */

import type { CatalogContext } from '#lib/catalog/tmdb-endpoint.ts';
import type { AppServices } from './app-services.ts';

/** The context `load` functions pass to the catalog. */
export function loadContext(services: AppServices, loadFetch: typeof fetch): CatalogContext {
	return { fetch: loadFetch, signal: services.navigation.signal };
}
