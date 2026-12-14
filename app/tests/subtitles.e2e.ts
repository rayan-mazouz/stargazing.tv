/**
 * Subtitles in the player (AGENTS.md, Player, Subtitles): one choice per language, showing its
 * best file (the provider's captions first, else the subtitle service's), rendered as text over
 * the picture; a chosen language's files show to pick from; a file loaded from the device, and
 * one the player can't read.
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

test('offers one choice per language, English first, the others behind More', async ({ page }) => {
	const subtitles = await openSubtitles(page);
	// The choices are toggle buttons; the panel's other buttons (close, load a file) are not.
	const choices = subtitles.locator('button[aria-pressed]');
	await expect(choices).toHaveText(['Off', 'English']);
	await subtitles.getByRole('button', { name: 'More languages (1)' }).click();
	await expect(choices).toHaveText(['Off', 'English', 'French']);
	await expect(subtitles.getByRole('button', { name: 'French' })).toBeFocused();
	await expect(subtitles.getByRole('button', { name: 'Off', pressed: true })).toBeVisible();
});

test("shows a language's best file over the picture, as text: the provider's captions first", async ({
	page
}) => {
	const subtitles = await openSubtitles(page);
	await subtitles.getByRole('button', { name: 'English' }).click();
	await expect(subtitles.getByRole('button', { name: 'English', pressed: true })).toBeVisible();
	await expect(page.getByText("The provider's own caption.")).toBeVisible();
});

test("shows the subtitle service's file of a language without captions", async ({ page }) => {
	const subtitles = await openSubtitles(page);
	await subtitles.getByRole('button', { name: 'More languages (1)' }).click();
	await subtitles.getByRole('button', { name: 'French' }).click();
	await expect(page.getByText(SUBTITLE_TEXT)).toBeVisible();
});

test('a chosen language offers its files to pick from, and one picked shows', async ({ page }) => {
	const subtitles = await openSubtitles(page);
	await subtitles.getByRole('button', { name: 'English' }).click();
	// The gear beside the language opens its files: the provider's captions showing, then the
	// service's, the same-cues ones one file.
	await subtitles.getByRole('button', { name: 'Choose the subtitle file' }).click();
	const providerCaptions = subtitles.getByRole('button', {
		name: 'Captions from the stream',
		pressed: true
	});
	await expect(providerCaptions).toBeVisible();
	const serviceFile = subtitles.getByRole('button', {
		name: 'Spirited.Away.2001.1080p.BluRay.srt'
	});
	await serviceFile.click();
	await expect(
		subtitles.getByRole('button', { name: 'Spirited.Away.2001.1080p.BluRay.srt', pressed: true })
	).toBeVisible();
	await expect(page.getByText(SUBTITLE_TEXT)).toBeVisible();
});

test("the arrows reach a language's gear and come back", async ({ page }) => {
	const subtitles = await openSubtitles(page);
	const english = subtitles.getByRole('button', { name: 'English', exact: true });
	await english.focus();
	await page.keyboard.press('ArrowRight');
	const gear = subtitles.getByRole('button', { name: 'Choose the subtitle file' }).first();
	await expect(gear).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(gear).toHaveAttribute('aria-expanded', 'true');
	await page.keyboard.press('ArrowLeft');
	await expect(english).toBeFocused();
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
		subtitles.getByText('This file has no subtitles the player can read.')
	).toBeVisible();
});
