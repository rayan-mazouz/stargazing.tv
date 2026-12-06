/**
 * SvelteKit's app-wide types. The app has no server, so only the error shape is declared: the
 * message SvelteKit gives a page when a route fails, shown by the shell's error page.
 * @module
 */

declare global {
	namespace App {
		interface Error {
			/** A message for the developer; the interface shows its own text for each status. */
			message: string;
		}
	}
}

export {};
