/**
 * The trailer player leaves nothing behind (AGENTS.md, Privacy): YouTube's embedded player is
 * faked by a page that reports the cookies and storage it finds, then writes its own; once the
 * dialog closes, the page's session holds no cookie, and the player opened again finds nothing.
 * (The website's referrer is added after Playwright's routes see a request, so the unit tests of
 * `trailers.ts` cover it.)
 * @module
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { launchApp, watchHealth } from './electron-app.ts';

/**
 * The fake player: shows what it found, then stores a cookie and a value of its own. Its own
 * document, so its script runs under no policy of the app's.
 */
const FAKE_PLAYER = `<!doctype html>
<meta charset="utf-8">
<title>Fake player</title>
<p id="found"></p>
<script>
	document.getElementById('found').textContent =
		'cookie: ' + (document.cookie || 'none') + ', storage: ' + (localStorage.getItem('player') ?? 'none');
	document.cookie = 'tracking=1; SameSite=None; Secure; Max-Age=3600';
	localStorage.setItem('player', 'seen');
</script>`;

let dataFolder: string;
let application: ElectronApplication | undefined;

test.beforeEach(() => {
	dataFolder = mkdtempSync(join(tmpdir(), 'stargazing-e2e-'));
});

test.afterEach(async () => {
	await application?.close();
	application = undefined;
	rmSync(dataFolder, { recursive: true, force: true });
});

/** The cookies of the page's session, by name. */
async function cookieNames(): Promise<unknown> {
	return application?.evaluate(async ({ session }) =>
		(await session.defaultSession.cookies.get({})).map((cookie) => cookie.name)
	);
}

/** Opens the trailer of the title on `page` and returns what its player found. */
async function openTrailer(page: Page): Promise<string> {
	await page.getByRole('button', { name: 'Trailer' }).click();
	const found = page.frameLocator('iframe').locator('#found');
	await expect(found).toHaveText(/^cookie: /);
	return (await found.textContent()) ?? '';
}

test('the trailer player leaves no cookie or storage behind', async () => {
	const launched = await launchApp(dataFolder);
	application = launched.application;
	const { page } = launched;
	await page.route('https://www.youtube-nocookie.com/**', (route) =>
		route.fulfill({ contentType: 'text/html', body: FAKE_PLAYER })
	);
	const problems = await watchHealth(page);
	await page.goto('app://stargazing/movie/129');

	expect(await openTrailer(page)).toBe('cookie: none, storage: none');
	await expect.poll(cookieNames).toContain('tracking');
	await page.keyboard.press('Escape');
	await expect(page.locator('iframe')).toHaveCount(0);
	await expect.poll(cookieNames).toEqual([]);

	expect(await openTrailer(page)).toBe('cookie: none, storage: none');
	expect(problems).toEqual([]);
});
