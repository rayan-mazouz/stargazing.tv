/**
 * SvelteKit's app-wide types. The website has no server of its own (it is prerendered), so only
 * the error shape is declared: the message SvelteKit gives a page when a route fails, shown by
 * the not-found page.
 * @module
 */

declare global {
	namespace App {
		interface Error {
			/** A message for the developer; the page shows its own text. */
			message: string;
		}
	}
}

export {};
