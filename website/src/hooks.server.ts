/**
 * The server hook, which only runs while the website is prerendered (the website has no server):
 * Paraglide's middleware gives each page the locale of its address, and the page template's
 * `%lang%` is filled with that locale.
 * @module
 */

import type { Handle } from '@sveltejs/kit/hooks';
import { paraglideMiddleware } from '#lib/i18n/messages/server.js';

export const handle: Handle = ({ event, resolve }) =>
	// Paraglide's request differs from SvelteKit's only for addresses a route strategy excludes,
	// and the website has none: SvelteKit's own request is kept.
	paraglideMiddleware(event.request, ({ locale }) => {
		return resolve(event, {
			transformPageChunk: ({ html }) => html.replace('%lang%', locale)
		});
	});
