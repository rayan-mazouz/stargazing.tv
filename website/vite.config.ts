/**
 * The website's build: SvelteKit prerendering every page in English and French
 * (`adapter-static`), with `invite.html` as the client-rendered shell of the invite pages,
 * Tailwind, Paraglide's compiled messages, Mingcute icons, the content security policy, the
 * latest release (from GitHub, or the manifest file at `RELEASE_MANIFEST`), the browser targets, and
 * the Vitest projects (unit tests in Node, component tests in Chromium).
 * @module
 */

import { paraglideVitePlugin } from '@inlang/paraglide-js';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { playwright } from '@vitest/browser-playwright';
import Icons from 'unplugin-icons/vite';
import * as v from 'valibot';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { messageCompilerOptions } from './i18n.config.ts';
import { CONTENT_SECURITY_POLICY_DIRECTIVES } from './src/lib/configuration/content-security-policy.ts';
import {
	releasesRepositorySchema,
	type ReleasesRepository
} from './src/lib/configuration/website-configuration.ts';
import {
	latestReleasePlugin,
	type LatestReleaseSource
} from './src/lib/releases/latest-release-plugin.ts';

/**
 * The oldest browsers the website supports: the first versions with the CSS Tailwind 4 and
 * horizon-design's OKLCH tokens need. Keep in step with `browserslist` in `package.json`.
 */
const BROWSER_TARGET = ['chrome111', 'edge111', 'firefox128', 'safari16.4'];

/** Every prerendered page, in each language: the French ones are under `/fr`. */
const PRERENDERED_PAGES = ['/', '/download', '/404', '/fr', '/fr/download', '/fr/404'] as const;

/**
 * Where the download pages' release comes from: a manifest file when `RELEASE_MANIFEST` names one
 * (the tests' fixture, set by `just`'s recipes; a release being previewed), otherwise the releases
 * repository's latest release on GitHub (`just deploy`), with CI's `GITHUB_TOKEN` when set.
 */
function releaseSource(repository: ReleasesRepository): LatestReleaseSource {
	const manifestPath = process.env['RELEASE_MANIFEST'];
	if (manifestPath !== undefined && manifestPath !== '')
		return { from: 'file', path: manifestPath };
	const token = process.env['GITHUB_TOKEN'];
	return { from: 'github', repository, token: token === '' ? undefined : token };
}

/** The releases repository of the build's environment (`PUBLIC_RELEASES_REPOSITORY`). */
function releasesRepository(mode: string): ReleasesRepository {
	const { PUBLIC_RELEASES_REPOSITORY } = loadEnv(mode, import.meta.dirname, 'PUBLIC_');
	return v.parse(releasesRepositorySchema, PUBLIC_RELEASES_REPOSITORY);
}

export default defineConfig(({ mode }) => ({
	plugins: [
		tailwindcss(),
		sveltekit({
			adapter: adapter({ fallback: 'invite.html', strict: true }),
			csp: { mode: 'hash', directives: CONTENT_SECURITY_POLICY_DIRECTIVES },
			prerender: { entries: [...PRERENDERED_PAGES], crawl: true },
			// Absolute asset paths: Cloudflare Pages serves `404.html` and `invite.html` at any depth.
			paths: { relative: false },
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
		Icons({ compiler: 'svelte' }),
		latestReleasePlugin(releaseSource(releasesRepository(mode)), releasesRepository(mode))
	],
	server: { port: 5174, strictPort: true },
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
				// Pre-bundled up front: discovered on a cold start, the optimizer bundled them while
				// Chromium imported the first test file, which then failed to load.
				optimizeDeps: {
					include: ['horizon-design', 'vitest-browser-svelte']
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
}));
