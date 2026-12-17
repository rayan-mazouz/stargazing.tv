/**
 * Smoke test of a packaged desktop app, started as a user would: the x64 Linux build
 * (`release/linux-unpacked/`, what its `.deb` and `.rpm` install) after packaging, or the
 * executable `STARGAZING_EXECUTABLE` names: the x64 AppImage (`just package-desktop`), or the app
 * the Windows installer installed (`scripts/windows-smoke.ts`).
 *
 * A packaged app opens no debugging channel (`src/main/refuse-debugging.ts`) and its fuses turn
 * the inspector off, so nothing drives it from inside: the test reads what it does from outside.
 * It starts from its ASAR, runs the app on its own origin (the page's IndexedDB appears in the
 * data folder) and the home page asks TMDB for its rows, and nothing outside the app's services
 * is asked for (Chromium's own downloads included), all through a proxy that refuses every
 * request, so nothing reaches a live service, and no host name resolves without it. Started
 * with a debugging switch, it exits at once with its refusal, before opening anything. What the
 * page shows is checked by the desktop suite (`tests/`), on the same shell unpackaged.
 * @module
 */

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { startRefusingProxy, type RefusingProxy } from './refusing-proxy.ts';

/** The packaged app's executable. */
const EXECUTABLE =
	process.env['STARGAZING_EXECUTABLE'] ??
	fileURLToPath(new URL('../../release/linux-unpacked/stargazing', import.meta.url));

/** Whether the executable is an AppImage, which holds its build in itself, mounted while it runs. */
const APPIMAGE = EXECUTABLE.endsWith('.AppImage');

/** Host resolution: nothing resolves, so only the proxy (an IP address) is reachable. */
const HOST_RESOLVER_RULES = '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1';

/**
 * The hosts the app may reach (`AGENTS.md`, External services): TMDB, telescope's services, the
 * trailer player, the downloads and the backend. Stream hosts are reached only while playing.
 */
const ALLOWED_HOSTS: ReadonlySet<string> = new Set(
	[
		'api.themoviedb.org',
		'image.tmdb.org',
		'api2.wing.st',
		'subs2.wing.st',
		'api.theintrodb.org',
		'api.hlowb.com',
		'api.fstcy.com',
		'www.youtube-nocookie.com',
		'download.stargazing.tv',
		'api.stargazing.tv'
	].map((host) => `${host}:443`)
);

/** The exit code of a start refused for a debugging switch (`src/main/refuse-debugging.ts`). */
const REFUSED_EXIT_CODE = 2;

let dataFolder: string;
let app: ChildProcess | undefined;
let proxy: RefusingProxy | undefined;

/** Stops `child` and its processes, and waits for it to exit, so it leaves its data folder. */
async function stop(child: ChildProcess | undefined): Promise<void> {
	if (child?.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
	const exited = new Promise((resolve) => child.once('exit', resolve));
	// Chromium's helper processes outlive a killed browser process on Windows unless killed too.
	if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
	else child.kill();
	await exited;
}

/** Whether `folder`, at any depth, holds the IndexedDB of the app's origin (`app://stargazing`). */
function holdsAppDatabase(folder: string): boolean {
	return readdirSync(folder, { recursive: true, encoding: 'utf8' }).some((path) =>
		/app_stargazing_\d+\.indexeddb\.leveldb$/.test(path)
	);
}

/** The exit code of `child` once it exits, with everything it wrote to standard error. */
function exitOf(child: ChildProcess): Promise<{ code: number | null; errors: string }> {
	let errors = '';
	child.stderr?.on('data', (chunk: Buffer) => {
		errors += chunk.toString('utf8');
	});
	return new Promise((resolve) => {
		child.once('exit', (code) => {
			resolve({ code, errors });
		});
	});
}

test.beforeEach(() => {
	dataFolder = mkdtempSync(join(tmpdir(), 'stargazing-packaged-'));
});

test.afterEach(async () => {
	await stop(app);
	await proxy?.close();
	rmSync(dataFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
});

test('the packaged app runs the app and asks only TMDB for the home page', async () => {
	if (!APPIMAGE) expect(existsSync(join(dirname(EXECUTABLE), 'resources', 'app.asar'))).toBe(true);
	proxy = await startRefusingProxy();
	const requestedHosts = proxy.requestedHosts;
	app = spawn(
		EXECUTABLE,
		[`--user-data-dir=${dataFolder}`, `--proxy-server=${proxy.address}`, HOST_RESOLVER_RULES],
		{ stdio: 'ignore' }
	);

	await expect.poll(() => holdsAppDatabase(dataFolder), { timeout: 60_000 }).toBe(true);
	await expect.poll(() => requestedHosts, { timeout: 60_000 }).toContain('api.themoviedb.org:443');
	expect(app.exitCode).toBeNull();
	expect(requestedHosts.filter((host) => !ALLOWED_HOSTS.has(host))).toEqual([]);
	expect(existsSync(join(dataFolder, 'DevToolsActivePort'))).toBe(false);
});

for (const debuggingSwitch of ['--remote-debugging-port=0', '--remote-debugging-pipe']) {
	test(`the packaged app refuses to start with ${debuggingSwitch}`, async () => {
		app = spawn(
			EXECUTABLE,
			[`--user-data-dir=${dataFolder}`, HOST_RESOLVER_RULES, debuggingSwitch],
			{
				// The pipes `--remote-debugging-pipe` talks over: file descriptors 3 and 4.
				stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe']
			}
		);
		const { code, errors } = await exitOf(app);

		expect(code).toBe(REFUSED_EXIT_CODE);
		expect(errors).toContain(`refusing to start with ${debuggingSwitch.replace(/=.*$/, '')}`);
		expect(existsSync(join(dataFolder, 'DevToolsActivePort'))).toBe(false);
		expect(holdsAppDatabase(dataFolder)).toBe(false);
	});
}
