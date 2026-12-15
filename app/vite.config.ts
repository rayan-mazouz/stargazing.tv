/**
 * The app's build: SvelteKit as a single-page app (`adapter-static` with an `index.html`
 * fallback), Tailwind, Paraglide's compiled messages, Mingcute icons, the content security
 * policy built from the public configuration, the app's version, the browser target, the
 * downloads worker's format, and the unit tests (Vitest, in Node). In the `e2e` mode, the
 * end-to-end suites' build: in `build-e2e/` (and `.svelte-kit-e2e/`, which `vite preview` serves),
 * with the stream API's exchange in the clear (`tests/services/build-plugin.ts`).
 * @module
 */

import { paraglideVitePlugin } from '@inlang/paraglide-js';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import Icons from 'unplugin-icons/vite';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { messageCompilerOptions } from './i18n.config.ts';
import packageJson from './package.json' with { type: 'json' };
import { HLS_CHUNK_NAME } from './scripts/hls-chunk-name.ts';
import { contentSecurityPolicyDirectives } from './src/lib/configuration/content-security-policy.ts';
import { parsePublicConfiguration } from './src/lib/configuration/public-configuration.ts';
import { clearStreamApiExchange } from './tests/services/build-plugin.ts';

/**
 * The oldest engine the build supports: Chromium 111, the first with the CSS features Tailwind 4
 * and horizon-design's OKLCH tokens need. Android TVs often run old WebViews, so nothing newer is
 * assumed. Keep in step with `browserslist` in `package.json`.
 */
const BROWSER_TARGET = ['chrome111'];

export default defineConfig(({ mode }) => {
	const configuration = parsePublicConfiguration(loadEnv(mode, import.meta.dirname, 'PUBLIC_'));
	const endToEnd = mode === 'e2e';
	const output = endToEnd ? 'build-e2e' : 'build';
	return {
		plugins: [
			...(endToEnd ? [clearStreamApiExchange()] : []),
			tailwindcss(),
			sveltekit({
				adapter: adapter({ pages: output, assets: output, fallback: 'index.html', strict: true }),
				...(endToEnd ? { outDir: '.svelte-kit-e2e' } : {}),
				csp: { mode: 'hash', directives: contentSecurityPolicyDirectives(configuration) },
				// The app's version (shown in Settings); the app is never served, so nothing polls it.
				version: { name: packageJson.version, pollInterval: 0 },
				compilerOptions: {
					// Runes mode for our code; libraries keep their own mode.
					runes: ({ filename }) =>
						filename.split(/[/\\]/).includes('node_modules') ? undefined : true
				}
			}),
			paraglideVitePlugin({
				...messageCompilerOptions,
				strategy: [...messageCompilerOptions.strategy]
			}),
			Icons({ compiler: 'svelte' })
		],
		build: {
			target: BROWSER_TARGET,
			cssTarget: BROWSER_TARGET,
			rolldownOptions: {
				// hls.js in a chunk of its own, which the bundle budget check finds by its name.
				output: {
					codeSplitting: {
						groups: [{ name: HLS_CHUNK_NAME, test: /[\\/]node_modules[\\/]hls\.js[\\/]/ }]
					}
				}
			}
		},
		// The downloads worker is a module worker (Chromium 80 and later), bundled as ES modules,
		// with its own plugins: it looks streams up too.
		worker: { format: 'es', plugins: () => (endToEnd ? [clearStreamApiExchange()] : []) },
		test: {
			expect: { requireAssertions: true },
			environment: 'node',
			include: ['src/**/*.test.ts'],
			// Vitest empties stylesheets by default; the colour themes' palettes are read from theirs.
			css: { include: [/colour-themes\.css/] }
		}
	};
});
