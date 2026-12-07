/**
 * The website's end-to-end suite: the production build served as Cloudflare Pages serves it
 * (wrangler's local emulation of Pages: `_headers`, `_redirects` and the nearest `404.html`),
 * driven in Chromium. Run through `just full`, after the build.
 * @module
 */

import { defineConfig, devices } from '@playwright/test';

const PORT = 4175;

export default defineConfig({
	testDir: './tests',
	testMatch: '**/*.e2e.ts',
	fullyParallel: true,
	forbidOnly: Boolean(process.env['CI']),
	reporter: process.env['CI'] ? [['list'], ['github']] : 'list',
	// Invite pages render in the browser, after their scripts load: on a machine under heavy load
	// (a load average of 65 on 16 cores), the first render took over Playwright's default 5 s.
	expect: { timeout: 15_000 },
	use: { baseURL: `http://localhost:${String(PORT)}` },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: {
		command: `pnpm exec wrangler pages dev build --port ${String(PORT)} --compatibility-date=2026-12-01`,
		// Ready once a page is served, not when the port opens: workerd answers its first requests
		// late on a loaded machine (30 s and more at a load average of 108 on 16 cores).
		url: `http://localhost:${String(PORT)}/`,
		timeout: 180_000,
		// wrangler's usage metrics stay off: tests never call outside services.
		env: { WRANGLER_SEND_METRICS: 'false' },
		reuseExistingServer: false
	}
});
