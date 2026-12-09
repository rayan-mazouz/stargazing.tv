/**
 * Smoke test of the packaged x64 Linux app (`release/linux-unpacked/`, what its `.deb` and `.rpm`
 * install): it starts from its ASAR, shows the home page under the content security policy,
 * exposes the bridge and nothing of Node. No request reaches a live service: every host name
 * fails to resolve, and TMDB is answered by the app suite's fixtures.
 * @module
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type Browser } from '@playwright/test';
import { routeTmdbFixtures } from '../../../app/tests/tmdb-fixtures.ts';

const UNPACKED = fileURLToPath(new URL('../../release/linux-unpacked/', import.meta.url));

let dataFolder: string;
let app: ChildProcess | undefined;
let browser: Browser | undefined;

/** Stops `process` and waits for it to exit, so it writes nothing in its data folder after. */
async function stop(process: ChildProcess | undefined): Promise<void> {
	if (process === undefined) return;
	if (process.exitCode !== null || process.signalCode !== null) return;
	const exited = new Promise((resolve) => process.once('exit', resolve));
	process.kill();
	await exited;
}

test.beforeEach(() => {
	dataFolder = mkdtempSync(join(tmpdir(), 'stargazing-packaged-'));
});

test.afterEach(async () => {
	await browser?.close();
	await stop(app);
	rmSync(dataFolder, { recursive: true, force: true });
});

test('the packaged app starts and shows the home page', async () => {
	expect(existsSync(join(UNPACKED, 'resources', 'app.asar'))).toBe(true);
	app = spawn(
		join(UNPACKED, 'stargazing'),
		[
			`--user-data-dir=${dataFolder}`,
			// Chromium picks a free port and writes it into the data folder.
			'--remote-debugging-port=0',
			'--host-resolver-rules=MAP * ~NOTFOUND'
		],
		{ stdio: 'ignore' }
	);
	const portFile = join(dataFolder, 'DevToolsActivePort');
	await expect.poll(() => existsSync(portFile), { timeout: 30_000 }).toBe(true);
	const port = readFileSync(portFile, 'utf8').split('\n')[0] ?? '';
	browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
	const page = browser.contexts()[0]?.pages()[0];
	if (page === undefined) throw new Error('the app has no window');
	await routeTmdbFixtures(page);
	await page.reload();

	await expect(page).toHaveURL('app://stargazing/');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
	await expect(page.getByRole('region', { name: 'Trending movies' })).toBeVisible();
	const globals = await page.evaluate(async () => ({
		bridge: typeof Reflect.get(window, 'stargazingDesktop'),
		process: typeof Reflect.get(window, 'process'),
		policy: (await fetch('/')).headers.get('content-security-policy')
	}));
	expect(globals.bridge).toBe('object');
	expect(globals.process).toBe('undefined');
	expect(globals.policy).toMatch(/^default-src 'none'; .*; frame-ancestors 'none'$/);
});
