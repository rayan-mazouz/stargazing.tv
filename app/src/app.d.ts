/**
 * SvelteKit's app-wide types. The app has no server, so only the error shape and one page data
 * field are declared: the message SvelteKit gives a page when a route fails, and the catalog
 * failure behind it, which the shell's error page turns into its own text and a retry action;
 * and the player's page's movie or episode, which the root layout's player opens.
 * @module
 */

import type { CatalogError } from '#lib/catalog/catalog-error.ts';
import type { WatchItem } from '#lib/player/watch-item.ts';

declare global {
	namespace App {
		interface Error {
			/** A message for the developer; the interface shows its own text for each status. */
			message: string;
			/** The catalog failure that made the route fail, when one did. */
			catalogError?: CatalogError;
		}

		interface PageData {
			/** The movie or episode the player's page plays: only that page has one. */
			watch?: WatchItem;
		}
	}
}

export {};
