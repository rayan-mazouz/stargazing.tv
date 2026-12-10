/**
 * The end-to-end suite: the end-to-end build (`vite build --mode e2e`, which `just e2e` makes)
 * served by `vite preview`, driven in Chromium, with every outside service faked
 * (`tests/app-test.ts`), and our backend in `wrangler dev` (local environment) for the
 * watch-together suite.
 * @module
 */

import { defineConfig, devices } from '@playwright/test';
import { BACKEND_ORIGIN } from './tests/services/backend.ts';

const PORT = 4173;

export default defineConfig({
	testDir: './tests',
	testMatch: '**/*.e2e.ts',
	fullyParallel: true,
	forbidOnly: Boolean(process.env['CI']),
	reporter: process.env['CI'] ? [['list'], ['github']] : 'list',
	use: { baseURL: `http://localhost:${String(PORT)}` },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: [
		{
			command: `pnpm exec vite preview --mode e2e --port ${String(PORT)} --strictPort`,
			port: PORT,
			reuseExistingServer: false
		},
		{
			command: `pnpm exec wrangler dev --port ${new URL(BACKEND_ORIGIN).port}`,
			cwd: '../backend',
			// wrangler's usage metrics stay off.
			env: { WRANGLER_SEND_METRICS: 'false' },
			port: Number(new URL(BACKEND_ORIGIN).port),
			reuseExistingServer: false
		}
	]
});
