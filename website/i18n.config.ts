/**
 * Paraglide's compiler options, shared by the Vite plugin (`vite.config.ts`, for builds, the dev
 * server and tests) and `scripts/generate-messages.ts` (which compiles the messages before lint
 * and type checks, since the compiled module is generated and not committed), so the two can't
 * compile differently.
 *
 * The locale comes from the URL. The website is in English only, at `/`; another language would
 * live under its own prefix (`/de/`). On the server (which only runs while the site is
 * prerendered), `paraglideMiddleware` in `src/hooks.server.ts` reads it from each prerendered
 * page's URL; in the browser, the `url` strategy reads the address bar.
 * @module
 */

import { fileURLToPath } from 'node:url';

/** Where the inlang project is, where the compiled messages go, and how the locale is chosen. */
export const messageCompilerOptions = {
	project: fileURLToPath(new URL('project.inlang', import.meta.url)),
	outdir: fileURLToPath(new URL('src/lib/i18n/messages', import.meta.url)),
	strategy: ['url', 'baseLocale'],
	// SvelteKit's default: `/download`, never `/download/`, which would redirect.
	trailingSlash: 'never',
	emitTsDeclarations: true
} as const;
