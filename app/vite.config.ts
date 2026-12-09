/**
 * The app's build: SvelteKit as a single-page app (`adapter-static` with an `index.html`
 * fallback), Tailwind, Paraglide's compiled messages, Mingcute icons, the content security
 * policy built from the public configuration, the app's version, the browser target, the
 * downloads worker's format, and the unit tests (Vitest, in Node).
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
import { contentSecurityPolicyDirectives } from './src/lib/configuration/content-security-policy.ts';
import { parsePublicConfiguration } from './src/lib/configuration/public-configuration.ts';

/**
 * The oldest engine the build supports: Chromium 111, the first with the CSS features Tailwind 4
 * and horizon-design's OKLCH tokens need. Android TVs often run old WebViews, so nothing newer is
 * assumed. Keep in step with `browserslist` in `package.json`.
 */
const BROWSER_TARGET = ['chrome111'];

export default defineConfig(({ mode }) => {
	const configuration = parsePublicConfiguration(loadEnv(mode, import.meta.dirname, 'PUBLIC_'));
	return {
		plugins: [
			tailwindcss(),
			sveltekit({
				adapter: adapter({ fallback: 'index.html', strict: true }),
				csp: { mode: 'hash', directives: contentSecurityPolicyDirectives(configuration) },
				// The app's version (the About page); the app is never served, so nothing polls it.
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
		build: { target: BROWSER_TARGET, cssTarget: BROWSER_TARGET },
		// The downloads worker is a module worker (Chromium 80 and later), bundled as ES modules.
		worker: { format: 'es' },
		test: {
			expect: { requireAssertions: true },
			environment: 'node',
			include: ['src/**/*.test.ts']
		}
	};
});
