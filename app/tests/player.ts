/**
 * The player in the end-to-end suites: reading its `<video>` element (where it is, whether it is
 * paused, its speed), waiting for it to play past a position, and opening its settings.
 * @module
 */

import { expect, type Locator, type Page } from '@playwright/test';

/** How long the first frames may take: the lookup, hls.js loading, the first segments. */
const START_TIMEOUT_MS = 30_000;

/** The player's position, in seconds. */
export function playerPosition(page: Page): Promise<number> {
	return page.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime);
}

/** Waits until the player plays past `seconds`. */
export async function waitForPlayback(page: Page, seconds: number): Promise<void> {
	await expect
		.poll(() => playerPosition(page), { timeout: START_TIMEOUT_MS })
		.toBeGreaterThan(seconds);
}

/** Whether the player is paused. */
export function playerPaused(page: Page): Promise<boolean> {
	return page.locator('video').evaluate((video: HTMLVideoElement) => video.paused);
}

/** The player's playback rate. */
export function playerRate(page: Page): Promise<number> {
	return page.locator('video').evaluate((video: HTMLVideoElement) => video.playbackRate);
}

/** Opens the player's settings and returns them. */
export async function openSettings(page: Page): Promise<Locator> {
	// Moving the pointer over the picture shows the controls.
	await page.locator('[data-player-surface]').hover();
	await page.getByRole('button', { name: 'Playback settings' }).click();
	return page.getByRole('dialog', { name: 'Playback settings' });
}
