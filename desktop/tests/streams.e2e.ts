/**
 * The desktop app playing and downloading from the fake stream host (`app/tests/services/`),
 * served over HTTPS on this machine, through the shell's own stream proxy: the host refuses any
 * request without the playback headers, which only the proxy adds. A download is written where
 * the save dialog says (the dialog answered by the test), as one MPEG-TS file holding every
 * segment unwrapped from its PNG, in order.
 * @module
 */

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { episodeSegments } from '../../app/tests/services/stream-host.ts';
import {
	startStreamHostServer,
	type StreamHostServer
} from '../../app/tests/services/stream-host-server.ts';
import type { StreamServices } from '../../app/tests/services/stream-services.ts';
import { launchApp, watchHealth } from './electron-app.ts';

let dataFolder: string;
let host: StreamHostServer;
let application: ElectronApplication | undefined;

test.beforeEach(async () => {
	dataFolder = mkdtempSync(join(tmpdir(), 'stargazing-e2e-'));
	host = await startStreamHostServer(dataFolder);
});

test.afterEach(async () => {
	await application?.close();
	application = undefined;
	await host.close();
	rmSync(dataFolder, { recursive: true, force: true });
});

/**
 * Launches the app with the providers `providers` answering, the test's host trusted, and
 * MegaPlay's pages (Vega's: the anime the tests play) asked of it.
 */
async function launch(providers: StreamServices['providers']): Promise<Page> {
	const launched = await launchApp(dataFolder, { providers, hostOrigin: host.origin });
	application = launched.application;
	await application.evaluate(async ({ session }, megaplayProxyRules) => {
		const proxy = session.fromPartition('stream-proxy');
		// The proxy's session trusts the test's certificate, for the test's names only.
		proxy.setCertificateVerifyProc((request, callback) => {
			const trusted =
				request.hostname.endsWith('.stream.test') || request.hostname === 'megaplay.buzz';
			callback(trusted ? 0 : -3);
		});
		// MegaPlay's pages through the tunnel to the test's host, the stream hosts directly.
		await proxy.setProxy({ proxyRules: megaplayProxyRules, proxyBypassRules: '*.stream.test' });
	}, host.megaplayProxyRules);
	return launched.page;
}

/** The player's position, in seconds. */
function playerPosition(page: Page): Promise<number> {
	return page.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime);
}

test('plays through the stream proxy, which sends the playback headers and no cookies', async () => {
	const page = await launch({
		Light: { kind: 'stream', layout: 'light' },
		Nebula: { kind: 'notFound' },
		Polaris: { kind: 'notFound' }
	});
	const problems = await watchHealth(page);
	await page.goto('app://stargazing/watch/movie/129');
	await expect.poll(() => playerPosition(page), { timeout: 30_000 }).toBeGreaterThan(1);
	expect(host.requests.length).toBeGreaterThan(0);
	// Each host gets its own set: MegaPlay's for Vega's pages (the movie is an anime), cinejoy's
	// for the stream API's hosts.
	for (const request of host.requests) {
		const megaplay = request.host === 'megaplay.buzz';
		expect(request).toMatchObject({
			origin: megaplay ? 'https://megaplay.buzz' : 'https://cinejoy.pk',
			referer: megaplay ? 'https://megaplay.buzz/' : 'https://cinejoy.pk/',
			cookie: undefined
		});
	}
	expect(problems).toEqual([]);
	expect(host.requests.some((request) => request.host === 'megaplay.buzz')).toBe(true);
});

test('downloads an episode where the save dialog says, unwrapped, whole', async () => {
	const page = await launch({
		Light: { kind: 'notFound' },
		Nebula: { kind: 'notFound' },
		Polaris: { kind: 'stream', layout: 'episode' }
	});
	const problems = await watchHealth(page);
	// A folder the dialog shows exists.
	const folder = join(dataFolder, 'Videos');
	mkdirSync(folder);
	await application?.evaluate(
		({ dialog }, chosen) => {
			dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: chosen });
		},
		join(folder, 'Edgerunners 1')
	);

	await page.goto('app://stargazing/series/105248');
	await page.getByRole('button', { name: 'Download episode 1: Let You Down' }).click();
	await page.goto('app://stargazing/downloads');
	const outcome = page.getByText(/^(?:Saved as|Failed:) /);
	await expect(outcome).toBeVisible({ timeout: 60_000 });
	await expect(outcome).toHaveText('Saved as Edgerunners 1.ts');

	const files = readdirSync(folder);
	expect(files).toEqual(['Edgerunners 1.ts']);
	const written = readFileSync(join(folder, 'Edgerunners 1.ts'));
	expect(written.equals(Buffer.concat(episodeSegments()))).toBe(true);
	expect(problems).toEqual([]);
});
