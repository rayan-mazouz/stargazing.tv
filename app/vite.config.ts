/**
 * The app's build: SvelteKit as a single-page app (`adapter-static` with an `index.html`
 * fallback), Tailwind, Paraglide's compiled messages, Mingcute icons, the content security
 * policy built from the public configuration, the browser target, and the Vitest projects (unit
 * tests in Node, component tests in Chromium).
 * @module
 */

import { paraglideVitePlugin } from '@inlang/paraglide-js';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { playwright } from '@vitest/browser-playwright';
import Icons from 'unplugin-icons/vite';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { messageCompilerOptions } from './i18n.config.ts';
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
		test: {
			expect: { requireAssertions: true },
			projects: [
				{
					extends: true,
					test: {
						name: 'unit',
						environment: 'node',
						include: ['src/**/*.test.ts'],
						exclude: ['src/**/*.svelte.test.ts']
					}
				},
				{
					extends: true,
					// Pre-bundle the dependencies the component tests load. Left to discovery on a cold start,
					// the optimizer bundled them while Chromium was importing the first test file, and that
					// import failed about one run in four ("Failed to fetch dynamically imported module").
					optimizeDeps: {
						include: ['horizon-design', 'horizon-design/tokens', 'vitest-browser-svelte']
					},
					test: {
						name: 'component',
						include: ['src/**/*.svelte.test.ts'],
						browser: {
							enabled: true,
							headless: true,
							provider: playwright(),
							instances: [{ browser: 'chromium' }]
						}
					}
				}
			]
		}
	};
});
