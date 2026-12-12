/**
 * A backup and its restore (AGENTS.md, Backups), across two installs sharing one backup folder,
 * as two devices syncing it would: the first backs up its library by hand; the second, with a
 * library of its own, finds that backup in the folder and restores it, merged with its library
 * or in its place (after backing its own library up first).
 * @module
 */

import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { launchApp } from './electron-app.ts';

let folder: string;
let backupFolder: string;
let application: ElectronApplication | undefined;

test.beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), 'stargazing-e2e-'));
	backupFolder = join(folder, 'Backups');
	mkdirSync(backupFolder);
});

test.afterEach(async () => {
	await application?.close();
	application = undefined;
	rmSync(folder, { recursive: true, force: true });
});

/** Launches an install with its own data folder, its backup folder already picked. */
async function launchInstall(name: string): Promise<Page> {
	const dataFolder = join(folder, name);
	mkdirSync(dataFolder);
	writeFileSync(
		join(dataFolder, 'backup-folder.json'),
		JSON.stringify({ format: 'stargazing-backup-folder', version: 0, path: backupFolder })
	);
	const launched = await launchApp(dataFolder);
	application = launched.application;
	return launched.page;
}

/** Adds the title at `path` to the watchlist. */
async function addToWatchlist(page: Page, path: string): Promise<void> {
	await page.goto(`app://stargazing${path}`);
	await page.getByRole('button', { name: 'Add to watch later' }).click();
	await expect(page.getByRole('button', { name: 'Remove from watch later' })).toBeVisible();
}

/** The names of the titles on the library's watchlist. */
async function watchlist(page: Page): Promise<string[]> {
	await page.getByRole('link', { name: 'Library' }).click();
	const links = page.getByRole('region', { name: 'Watch later' }).getByRole('link');
	await expect(links.first()).toBeVisible();
	return links.allInnerTexts();
}

/** Backs the first install's library (Spirited Away on its watchlist) up, then closes it. */
async function backUpFirstInstall(): Promise<void> {
	const page = await launchInstall('first');
	await addToWatchlist(page, '/movie/129');
	await page.goto('app://stargazing/settings');
	const backups = page.locator('#backups');
	await backups.getByRole('button', { name: 'Back up now' }).click();
	await expect(backups.getByRole('status').first()).toContainText('Backed up at');
	await application?.close();
	application = undefined;
	expect(readdirSync(backupFolder)).toHaveLength(1);
}

/** Opens the backup of the other install from the second install's settings. */
async function openOtherBackup(page: Page): Promise<Locator> {
	await page.goto('app://stargazing/settings');
	const backups = page.locator('#backups');
	await expect(
		backups.getByText(/^Device [0-9a-z]{8} · Progress: 0 · Watch later: 1$/)
	).toBeVisible();
	await backups.getByRole('button', { name: 'Restore…' }).click();
	const dialog = page.getByRole('dialog', { name: 'Restore this backup?' });
	await expect(dialog).toBeVisible();
	return dialog;
}

test('restores a backup merged with the library', async () => {
	await backUpFirstInstall();
	const page = await launchInstall('second');
	await addToWatchlist(page, '/series/105248');

	const dialog = await openOtherBackup(page);
	await dialog.getByRole('button', { name: 'Merge' }).click();
	await expect(page.getByText('The backup is restored.').first()).toBeVisible();
	const titles = await watchlist(page);
	expect(titles.some((title) => title.includes('Spirited Away'))).toBe(true);
	expect(titles.some((title) => title.includes('Cyberpunk: Edgerunners'))).toBe(true);
	// Kept on the device: the library reads the same once the app starts again.
	await page.reload();
	await expect(page.getByRole('region', { name: 'Watch later' }).getByRole('link')).toHaveCount(2);
});

test('restores a backup in place of the library, backed up first', async () => {
	await backUpFirstInstall();
	const page = await launchInstall('second');
	await addToWatchlist(page, '/series/105248');

	const dialog = await openOtherBackup(page);
	await dialog.getByRole('button', { name: 'Replace' }).click();
	await expect(page.getByText('The backup is restored.').first()).toBeVisible();
	const titles = await watchlist(page);
	expect(titles).toHaveLength(1);
	expect(titles[0]).toContain('Spirited Away');
	// Kept on the device: the library reads the same once the app starts again.
	await page.reload();
	await expect(
		page.getByRole('region', { name: 'Watch later' }).getByRole('link', { name: /^Spirited Away/ })
	).toBeVisible();
	await expect(page.getByRole('region', { name: 'Watch later' }).getByRole('link')).toHaveCount(1);
	// The second install's own library, backed up before it was replaced.
	expect(readdirSync(backupFolder)).toHaveLength(2);
});
