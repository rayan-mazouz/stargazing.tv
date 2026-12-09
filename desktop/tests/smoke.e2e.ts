/**
 * Smoke test of the built desktop app: it starts, shows the home page under the content
 * security policy, exposes only the bridge, keeps its window on the app, fetches through the
 * stream proxy from a real host (redirects and no CORS headers included), backs up into the
 * folder the user picked (by hand, and as the window closes when a backup is due), and hands the app the `stargazing://` link a second launch hands to the
 * running instance. (The link the app was
 * launched with is taken by the app itself before a test can listen: the unit tests of
 * `deep-links.ts` cover it, and the room page it opens comes with watch together, M10.)
 *
 * It launches `dist/` unpackaged: the packages' fuses turn off the inspector Playwright drives
 * Electron's main process with, which is their purpose. Each launch gets its own data folder.
 * @module
 */

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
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

/** A backup folder, remembered as the system's picker would have left it. */
function pickBackupFolder(): string {
	const folder = join(dataFolder, 'Backups');
	mkdirSync(folder);
	writeFileSync(
		join(dataFolder, 'backup-folder.json'),
		JSON.stringify({ format: 'stargazing-backup-folder', version: 0, path: folder })
	);
	return folder;
}

test('backs up into the folder the user picked', async () => {
	const folder = pickBackupFolder();
	const page = await launch();
	await page.getByRole('link', { name: 'Settings' }).first().click();
	const section = page.locator('#backups');
	await expect(section.getByText(folder, { exact: true })).toBeVisible();
	await section.getByRole('button', { name: 'Back up now' }).click();
	await expect(section.getByRole('status').first()).toContainText('Backed up at');
	const names = readdirSync(folder);
	expect(names).toHaveLength(1);
	expect(names[0]).toMatch(
		/^stargazing-backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z-[0-9a-z]{8}\.json$/
	);
	const backup: unknown = JSON.parse(readFileSync(join(folder, names[0] ?? ''), 'utf8'));
	expect(backup).toMatchObject({ format: 'stargazing.backup', version: 0 });
	await expect(section.getByText('This device', { exact: false })).toBeVisible();
});

test('makes a backup that is due as the window closes', async () => {
	const folder = pickBackupFolder();
	const page = await launch();
	await page.getByRole('link', { name: 'Settings' }).first().click();
	await page.locator('#backups').getByText('Back up automatically').click();
	await page.getByText('Show specials').click();
	expect(readdirSync(folder)).toEqual([]);
	await application.close();
	expect(readdirSync(folder)).toHaveLength(1);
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

/** What the fake stream host received: the host it was asked as, the path and the headers. */
interface HostRequest {
	readonly host: string | undefined;
	readonly path: string | undefined;
	readonly origin: string | undefined;
	readonly referer: string | undefined;
	readonly range: string | undefined;
	readonly cookie: string | undefined;
}

/** The port `server` listens on. */
function portOf(server: Server): number {
	const address = server.address();
	if (address === null || typeof address === 'string')
		throw new Error('the server is not listening');
	return address.port;
}

/** The fake stream host's two names; the app resolves both to this machine (see below). */
const STREAM_HOSTS = ['media.stream.test', 'other.stream.test'];

/**
 * A local HTTPS stream host, with a certificate made for the test, that sends no CORS headers.
 * `/redirect` sends to the other name's `/segment.ts` (another origin), `/refused-redirect` to
 * an IP address, and `/segment.ts` answers ten bytes and headers the proxy must not pass.
 */
async function startStreamHost(folder: string): Promise<{
	server: Server;
	port: number;
	requests: HostRequest[];
}> {
	const key = join(folder, 'key.pem');
	const certificate = join(folder, 'certificate.pem');
	const names = STREAM_HOSTS.map((name) => `DNS:${name}`).join(',');
	await promisify(execFile)('openssl', [
		'req',
		'-x509',
		'-newkey',
		'ec',
		'-pkeyopt',
		'ec_paramgen_curve:prime256v1',
		'-nodes',
		'-days',
		'1',
		'-subj',
		`/CN=${STREAM_HOSTS[0] ?? ''}`,
		'-addext',
		`subjectAltName=${names}`,
		'-keyout',
		key,
		'-out',
		certificate
	]);
	const requests: HostRequest[] = [];
	const server = createServer({ key: readFileSync(key), cert: readFileSync(certificate) });
	server.on('request', (request, response) => {
		requests.push({
			host: request.headers.host,
			path: request.url,
			origin: request.headers.origin,
			referer: request.headers.referer,
			range: request.headers.range,
			cookie: request.headers.cookie
		});
		const port = String(portOf(server));
		if (request.url === '/redirect') {
			response.writeHead(302, { location: `https://${STREAM_HOSTS[1] ?? ''}:${port}/segment.ts` });
		} else if (request.url === '/refused-redirect') {
			response.writeHead(302, { location: `https://127.0.0.1:${port}/segment.ts` });
		} else if (request.url === '/segment.ts') {
			response.writeHead(206, {
				'content-type': 'video/mp2t',
				'content-length': '10',
				'content-range': 'bytes 0-9/100',
				'accept-ranges': 'bytes',
				'set-cookie': 'tracking=1',
				'cache-control': 'max-age=60'
			});
			response.write('0123456789');
		} else {
			response.writeHead(404);
		}
		response.end();
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	return { server, port: portOf(server), requests };
}

test('the stream proxy follows redirects to a host that sends no CORS headers', async () => {
	const host = await startStreamHost(dataFolder);
	try {
		// Both names resolve to the local host, which the proxy would refuse by address.
		const page = await launch(`--host-resolver-rules=MAP *.stream.test 127.0.0.1`);
		await application.evaluate(({ session }) => {
			// The proxy's session trusts the test's certificate, for the test's names only.
			session.fromPartition('stream-proxy').setCertificateVerifyProc((request, callback) => {
				callback(request.hostname.endsWith('.stream.test') ? 0 : -3);
			});
		});
		const origin = `https://${STREAM_HOSTS[0] ?? ''}:${String(host.port)}`;
		const results = await page.evaluate(async (base) => {
			const proxied = (path: string): Promise<Response> =>
				fetch(`/stream?url=${encodeURIComponent(base + path)}`, {
					headers: { range: 'bytes=0-9' }
				});
			const followed = await proxied('/redirect');
			const refused = await proxied('/refused-redirect');
			return {
				status: followed.status,
				body: await followed.text(),
				headers: [...followed.headers.keys()].sort(),
				refused: refused.status
			};
		}, origin);
		expect(results).toEqual({
			status: 206,
			body: '0123456789',
			headers: [
				'accept-ranges',
				'content-length',
				'content-range',
				'content-security-policy',
				'content-type',
				'x-content-type-options'
			],
			refused: 502
		});
		const sent = {
			origin: 'https://cinejoy.pk',
			referer: 'https://cinejoy.pk/',
			range: 'bytes=0-9'
		};
		expect(host.requests).toEqual([
			{
				host: `${STREAM_HOSTS[0] ?? ''}:${String(host.port)}`,
				path: '/redirect',
				...sent,
				cookie: undefined
			},
			{
				host: `${STREAM_HOSTS[1] ?? ''}:${String(host.port)}`,
				path: '/segment.ts',
				...sent,
				cookie: undefined
			},
			{
				host: `${STREAM_HOSTS[0] ?? ''}:${String(host.port)}`,
				path: '/refused-redirect',
				...sent,
				cookie: undefined
			}
		]);
	} finally {
		host.server.close();
	}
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
