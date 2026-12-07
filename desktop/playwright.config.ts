/**
 * The desktop shell's end-to-end suite: the built app (`dist/`, from `scripts/build.ts`) launched
 * in Electron through Playwright. Run through `just full`, after the build.
 * @module
 */

import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: './tests',
	testMatch: '**/*.e2e.ts',
	// Each test launches its own instance of the app; the single-instance test launches two.
	workers: 1,
	// A cold start of Electron (its first launch reads the whole app) took up to 33 s on a machine
	// busy packaging; each test waits on real process starts, so the bound is generous.
	timeout: 90_000,
	forbidOnly: Boolean(process.env['CI']),
	reporter: process.env['CI'] ? [['list'], ['github']] : 'list'
});
