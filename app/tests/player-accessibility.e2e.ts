/**
 * axe on the player, in the light and the dark theme: an episode playing with its controls shown,
 * then each of its panels open (playback settings, subtitles, episodes) and the keyboard
 * shortcuts dialog. The other pages are checked by `accessibility.e2e.ts`.
 * @module
 */

import type { Page } from '@playwright/test';
import { expect, test } from './app-test.ts';
import { expectNoAxeViolations } from './axe.ts';
import { waitForPlayback } from './player.ts';

/** Moves the pointer over the picture, which shows the controls. */
async function showControls(page: Page): Promise<void> {
	await page.locator('[data-player-surface]').hover();
	await expect(page.getByRole('button', { name: 'Playback settings' })).toBeVisible();
}

for (const colorScheme of ['light', 'dark'] as const) {
	test.describe(`${colorScheme} theme`, () => {
		test.use({ colorScheme });

		test('the player and its panels pass axe', async ({ page }) => {
			await page.goto('/watch/series/105248/1/1');
			await waitForPlayback(page, 1);
			await showControls(page);
			await expectNoAxeViolations(page);

			for (const panel of ['Playback settings', 'Subtitles', 'Episodes']) {
				await showControls(page);
				await page.getByRole('button', { name: panel }).click();
				const dialog = page.getByRole('dialog', { name: panel });
				await expect(dialog).toBeVisible();
				await expectNoAxeViolations(page);
				await page.keyboard.press('Escape');
				await expect(dialog).toBeHidden();
			}
		});

		test('the keyboard shortcuts pass axe', async ({ page }) => {
			await page.goto('/watch/series/105248/1/1');
			await waitForPlayback(page, 1);
			await showControls(page);
			await page.getByRole('button', { name: 'Playback settings' }).click();
			await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
			await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
			await expectNoAxeViolations(page);
		});
	});
}
