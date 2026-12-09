/**
 * Subtitles in the player (AGENTS.md, Player, Subtitles): the provider's captions and the
 * subtitle service's files, grouped by language, the provider's first; a chosen file rendered as
 * text over the picture; a file loaded from the device, and one the player can't read.
 * @module
 */

import type { Locator, Page } from '@playwright/test';
import { expect, test } from './app-test.ts';
import { waitForPlayback } from './player.ts';
import { SUBTITLE_TEXT } from './services/stream-services.ts';

/** Starts the movie and opens the subtitles. */
async function openSubtitles(page: Page): Promise<Locator> {
	await page.goto('/watch/movie/129');
	await waitForPlayback(page, 1);
	await page.locator('[data-player-surface]').hover();
	await page.getByRole('button', { name: 'Subtitles' }).click();
	return page.getByRole('dialog', { name: 'Subtitles' });
}

test('lists every file by language, the provider captions first', async ({ page }) => {
	const subtitles = await openSubtitles(page);
	await expect(subtitles.getByRole('heading', { level: 3 })).toHaveText([
		'English',
		'French',
		'Style'
	]);
	// The choices are toggle buttons; the panel's other buttons (close, load a file) are not.
	const choices = subtitles.locator('button[aria-pressed]');
	await expect(choices).toHaveCount(5);
	await expect(choices).toContainText([
		'Off',
		/^en\s*Provider/,
		'Spirited.Away.2001.1080p.BluRay.srt',
		'Spirited.Away.2001.WEB.vtt',
		'Le.Voyage.de.Chihiro.2001.srt'
	]);
	await expect(subtitles.getByRole('button', { name: 'Off', pressed: true })).toBeVisible();
});

test('shows the chosen file over the picture, as text', async ({ page }) => {
	const subtitles = await openSubtitles(page);
	await subtitles.getByRole('button', { name: 'Spirited.Away.2001.1080p.BluRay.srt' }).click();
	await expect(
		subtitles.getByRole('button', { name: 'Spirited.Away.2001.1080p.BluRay.srt', pressed: true })
	).toBeVisible();
	await expect(page.getByText(SUBTITLE_TEXT)).toBeVisible();
});

test("shows the provider's captions", async ({ page }) => {
	const subtitles = await openSubtitles(page);
	await subtitles.getByRole('button', { name: /^en/ }).click();
	await expect(page.getByText("The provider's own caption.")).toBeVisible();
});

test('loads a file from the device', async ({ page }) => {
	const subtitles = await openSubtitles(page);
	const chooser = page.waitForEvent('filechooser');
	await subtitles.getByRole('button', { name: 'Load a file…' }).click();
	await (
		await chooser
	).setFiles({
		name: 'mine.srt',
		mimeType: 'application/x-subrip',
		buffer: Buffer.from('1\n00:00:00,500 --> 00:00:59,000\nA line from my own file.\n')
	});
	await expect(subtitles.getByRole('button', { name: 'mine.srt', pressed: true })).toBeVisible();
	await expect(page.getByText('A line from my own file.')).toBeVisible();
});

test('says when a file holds no subtitles it can read', async ({ page }) => {
	const subtitles = await openSubtitles(page);
	const chooser = page.waitForEvent('filechooser');
	await subtitles.getByRole('button', { name: 'Load a file…' }).click();
	await (
		await chooser
	).setFiles({ name: 'notes.srt', mimeType: 'text/plain', buffer: Buffer.from('not subtitles') });
	await expect(
		subtitles.getByText('This file holds no subtitles the player can read.')
	).toBeVisible();
});
