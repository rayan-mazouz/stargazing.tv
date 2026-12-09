/**
 * The end-to-end suite: the end-to-end build (`vite build --mode e2e`, which `just e2e` makes)
 * served by `vite preview`, driven in Chromium, with every outside service faked
 * (`tests/app-test.ts`). The global setup makes the fake stream host's media.
 * @module
 */

import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
	testDir: './tests',
	testMatch: '**/*.e2e.ts',
	globalSetup: './tests/global-setup.ts',
	fullyParallel: true,
	forbidOnly: Boolean(process.env['CI']),
	reporter: process.env['CI'] ? [['list'], ['github']] : 'list',
	use: { baseURL: `http://localhost:${String(PORT)}` },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: {
		command: `pnpm exec vite preview --mode e2e --port ${String(PORT)} --strictPort`,
		port: PORT,
		reuseExistingServer: false
	}
});
