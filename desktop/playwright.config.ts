/**
 * The desktop shell's end-to-end suite: the suite's app (`dist-e2e/`, from `scripts/build.ts`
 * with `--end-to-end`) launched in Electron through Playwright, with the app suite's fakes
 * (`tests/electron-app.ts`). The global setup makes the fake stream host's media. Run through
 * `just full`, after the build.
 * @module
 */

import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: './tests',
	testMatch: '**/*.e2e.ts',
	// The packaged app's smoke test runs after packaging (`playwright.packaged.config.ts`).
	testIgnore: 'packaged/**',
	globalSetup: '../app/tests/global-setup.ts',
	// Each test launches its own instance of the app; the single-instance test launches two.
	workers: 1,
	// A cold start of Electron (its first launch reads the whole app) took up to 33 s on a machine
	// busy packaging; each test waits on real process starts, so the bound is generous.
	timeout: 90_000,
	forbidOnly: Boolean(process.env['CI']),
	reporter: process.env['CI'] ? [['list'], ['github']] : 'list'
});
