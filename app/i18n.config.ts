/**
 * Paraglide's compiler options, shared by the Vite plugin (`vite.config.ts`, for builds, the dev
 * server and tests) and `scripts/generate-messages.ts` (which compiles the messages before lint
 * and type checks, since the compiled module is generated and not committed). One definition, so
 * the two can't compile differently.
 * @module
 */

import { fileURLToPath } from 'node:url';

/** Where the inlang project is, where the compiled messages go, and how the locale is chosen. */
export const messageCompilerOptions = {
	project: fileURLToPath(new URL('project.inlang', import.meta.url)),
	outdir: fileURLToPath(new URL('src/lib/i18n/messages', import.meta.url)),
	// No detection, cookie or URL prefix: the "App language" setting chooses the locale, through
	// `getLocale`, which `i18n/app-language.ts` points at it; the base locale until then.
	strategy: ['baseLocale'],
	emitTsDeclarations: true
} as const;
