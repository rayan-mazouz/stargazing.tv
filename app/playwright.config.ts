/**
 * The end-to-end suite: the production build served by `vite preview`, driven in Chromium. Run
 * through `just full`, after the build.
 * @module
 */

import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
	testDir: './tests',
	testMatch: '**/*.e2e.ts',
	fullyParallel: true,
	forbidOnly: Boolean(process.env['CI']),
	reporter: process.env['CI'] ? [['list'], ['github']] : 'list',
	use: { baseURL: `http://localhost:${String(PORT)}` },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: {
		command: `pnpm exec vite preview --port ${String(PORT)} --strictPort`,
		port: PORT,
		reuseExistingServer: false
	}
});
