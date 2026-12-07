/**
 * Smoke test of the built desktop app: it starts, shows the home page under the content
 * security policy, exposes only the bridge, keeps its window on the app, and hands the app the
 * `stargazing://` link a second launch hands to the running instance. (The link the app was
 * launched with is taken by the app itself before a test can listen: the unit tests of
 * `deep-links.ts` cover it, and the room page it opens comes with watch together, M10.)
 *
 * It launches `dist/` unpackaged: the packages' fuses turn off the inspector Playwright drives
 * Electron's main process with, which is their purpose. Each launch gets its own data folder.
 * @module
 */

import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';

const APP = fileURLToPath(new URL('../dist', import.meta.url));
const INVITE = 'stargazing://together/7KQ2-M9XD';
const LINK = { destination: 'together', code: '7KQ2M9XD' };

/** Arguments that launch the app with `dataFolder` as its data folder. */
function launchArguments(dataFolder: string, ...extra: string[]): string[] {
	return [APP, `--user-data-dir=${dataFolder}`, ...extra];
}

/** The environment of a launch: the test's, without development mode. */
function launchEnvironment(): Record<string, string> {
	const environment: Record<string, string> = {};
	for (const [name, value] of Object.entries(process.env)) {
		if (value !== undefined && name !== 'STARGAZING_DEVELOPMENT_SERVER') environment[name] = value;
	}
	return environment;
}

let dataFolder: string;
let application: ElectronApplication;

test.beforeEach(() => {
	dataFolder = mkdtempSync(join(tmpdir(), 'stargazing-e2e-'));
});

test.afterEach(async () => {
	await application.close();
	rmSync(dataFolder, { recursive: true, force: true });
});

/** Launches the app with `extra` arguments and returns its window, its page loaded. */
async function launch(...extra: string[]): Promise<Page> {
	application = await _electron.launch({
		args: launchArguments(dataFolder, ...extra),
		env: launchEnvironment()
	});
	const page = await application.firstWindow();
	await page.waitForLoadState('load');
	return page;
}

/** Problems the page reports from now on: policy violations, uncaught errors, console errors. */
async function watchHealth(page: Page): Promise<string[]> {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
	page.on('console', (message) => {
		if (message.type() === 'error') problems.push(`console: ${message.text()}`);
	});
	await page.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (event) => {
			// eslint-disable-next-line no-console -- reports the violation to the console listener above
			console.error(`policy violation: ${event.violatedDirective} ${event.blockedURI}`);
		});
	});
	// Reload, so the page runs again with the listeners in place from its very start.
	await page.reload();
	return problems;
}

test('shows the home page under the content security policy', async () => {
	const page = await launch();
	const problems = await watchHealth(page);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
	await expect(page).toHaveURL('app://stargazing/');
	const policy = await page.evaluate(async () =>
		(await fetch('/')).headers.get('content-security-policy')
	);
	expect(policy).toMatch(/^default-src 'none'; .*; frame-ancestors 'none'$/);
	expect(problems).toEqual([]);
});

test('exposes the bridge and nothing of Node', async () => {
	const page = await launch();
	const globals = await page.evaluate(() => ({
		bridge: typeof Reflect.get(window, 'stargazingDesktop'),
		version: String(Reflect.get(Object(Reflect.get(window, 'stargazingDesktop')), 'version')),
		require: typeof Reflect.get(window, 'require'),
		process: typeof Reflect.get(window, 'process')
	}));
	expect(globals).toEqual({
		bridge: 'object',
		version: '0',
		require: 'undefined',
		process: 'undefined'
	});
});

test('refuses navigation away from the app and new windows', async () => {
	const page = await launch();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
	await application.evaluate(({ BrowserWindow, shell }) => {
		// Record links instead of opening the system browser, and every navigation the page tries.
		const opened: string[] = [];
		const attempted: string[] = [];
		Reflect.set(globalThis, 'openedExternally', opened);
		Reflect.set(globalThis, 'attemptedNavigations', attempted);
		shell.openExternal = (url) => {
			opened.push(url);
			return Promise.resolve();
		};
		for (const window of BrowserWindow.getAllWindows()) {
			window.webContents.on('will-navigate', (event) => attempted.push(event.url));
		}
	});
	const attempted = (): Promise<unknown> =>
		application.evaluate((): unknown => Reflect.get(globalThis, 'attemptedNavigations'));

	// The stream proxy is on the app's origin, but a proxied file never runs as a page.
	const targets = [
		'http://example.com/',
		'https://www.themoviedb.org/',
		`app://stargazing/stream?url=${encodeURIComponent('https://cdn.example.com/a.ts')}`
	];
	for (const [index, target] of targets.entries()) {
		await page.evaluate((url) => {
			window.location.href = url;
		}, target);
		// The shell's own listener ran before the recording one, so the navigation is decided.
		await expect.poll(attempted).toEqual(targets.slice(0, index + 1));
		expect(await page.evaluate(() => window.location.href)).toBe('app://stargazing/');
	}

	const opened = await page.evaluate(() => [
		window.open('app://stargazing/') === null,
		window.open('http://example.com/') === null,
		window.open('https://www.imdb.com/') === null
	]);
	expect(opened).toEqual([true, true, true]);
	expect(application.windows()).toHaveLength(1);

	const external = await application.evaluate((): unknown =>
		Reflect.get(globalThis, 'openedExternally')
	);
	expect(external).toEqual(['https://www.themoviedb.org/', 'https://www.imdb.com/']);
});

test('the stream proxy refuses what its rules forbid', async () => {
	const page = await launch();
	const statuses = await page.evaluate(async () => {
		const forbidden = [
			'http://example.com/a.m3u8',
			'https://127.0.0.1/a.m3u8',
			'https://localhost/a.m3u8'
		];
		return Promise.all(
			forbidden.map(async (url) => (await fetch(`/stream?url=${encodeURIComponent(url)}`)).status)
		);
	});
	expect(statuses).toEqual([400, 400, 400]);
});

/** Listens to deep links through the bridge, as the app does, collecting them on the page. */
async function collectDeepLinks(page: Page): Promise<() => Promise<unknown>> {
	await page.evaluate(() => {
		const links: unknown[] = [];
		Reflect.set(window, 'receivedDeepLinks', links);
		const bridge: unknown = Reflect.get(window, 'stargazingDesktop');
		const listen: unknown = Reflect.get(Object(bridge), 'listenToDeepLinks');
		if (typeof listen !== 'function') throw new Error('the bridge has no listenToDeepLinks');
		Reflect.apply(listen, bridge, [(link: unknown) => links.push(link)]);
	});
	return () => page.evaluate((): unknown => Reflect.get(window, 'receivedDeepLinks'));
}

test('a second launch hands its deep link to the running instance', async () => {
	const page = await launch();
	const problems = await watchHealth(page);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
	const received = await collectDeepLinks(page);
	// The second instance finds the first one's lock in the same data folder, hands it its
	// arguments and quits.
	const electron = await application.evaluate(() => process.execPath);
	await promisify(execFile)(electron, launchArguments(dataFolder, '--', INVITE), {
		env: launchEnvironment()
	});
	await expect.poll(received).toEqual([LINK]);
	expect(application.windows()).toHaveLength(1);
	// The app opened the room page too, which it refuses until M10, without an error.
	expect(problems).toEqual([]);
});
