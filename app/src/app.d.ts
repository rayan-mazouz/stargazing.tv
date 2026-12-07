/**
 * SvelteKit's app-wide types. The app has no server, so only the error shape is declared: the
 * message SvelteKit gives a page when a route fails, and the catalog failure behind it, which the
 * shell's error page turns into its own text and a retry action.
 * @module
 */

import type { CatalogError } from '#lib/catalog/catalog-error.ts';

declare global {
	namespace App {
		interface Error {
			/** A message for the developer; the interface shows its own text for each status. */
			message: string;
			/** The catalog failure that made the route fail, when one did. */
			catalogError?: CatalogError;
		}
	}
}

export {};
