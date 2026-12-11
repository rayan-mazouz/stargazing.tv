/**
 * The smoke test of the packaged app (`tests/packaged/`), run by `just package-desktop` on Linux
 * once the packages are made: the x64 Linux build, as its `.deb` and `.rpm` install it, then its
 * AppImage, each started as a user would and checked from outside: nothing drives it from inside
 * (its fuses turn off the inspector Playwright's Electron support needs, and it refuses the
 * remote-debugging switches).
 * @module
 */

import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: './tests/packaged',
	testMatch: '**/*.e2e.ts',
	workers: 1,
	timeout: 90_000,
	forbidOnly: Boolean(process.env['CI']),
	reporter: process.env['CI'] ? [['list'], ['github']] : 'list'
});
