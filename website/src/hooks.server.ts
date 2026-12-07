/**
 * The server hook, which only runs while the website is prerendered (the website has no server):
 * Paraglide's middleware gives each page the locale of its address, and the page template's
 * placeholders are filled: `%lang%` with that locale, and the theme colours of the browser's
 * interface with horizon-design's background, for each theme. The colours are filled in here, at
 * build time, so no script carries them.
 * @module
 */

import type { Handle } from '@sveltejs/kit/hooks';
import { tokenValues } from 'horizon-design/tokens';
import { paraglideMiddleware } from '#lib/i18n/messages/server.js';

export const handle: Handle = ({ event, resolve }) =>
	// Paraglide's request differs from SvelteKit's only for addresses a route strategy excludes,
	// and the website has none: SvelteKit's own request is kept.
	paraglideMiddleware(event.request, ({ locale }) => {
		return resolve(event, {
			transformPageChunk: ({ html }) =>
				html
					.replace('%lang%', locale)
					.replace('%theme.dark%', tokenValues.dark.background.hex)
					.replace('%theme.light%', tokenValues.light.background.hex)
		});
	});
