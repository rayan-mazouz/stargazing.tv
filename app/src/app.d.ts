/**
 * SvelteKit's app-wide types. The app has no server, so only the error shape, one page data
 * field and one page state field are declared: the message SvelteKit gives a page when a route
 * fails, and the catalog failure behind it, which the shell's error page turns into its own text
 * and a retry action; the player's page's movie or episode, which the root layout's player opens;
 * and whether the user chose it.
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

		interface PageState {
			/** A player's page reached by the user's choice of its movie or episode (`watch-choice.ts`). */
			watchChosen?: true;
		}

		interface PageData {
			/** The movie or episode the player's page plays: only that page has one. */
			watch?: WatchItem;
		}
	}
}

export {};
