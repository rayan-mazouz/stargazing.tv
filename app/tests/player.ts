/**
 * Reading the player's `<video>` element in the end-to-end suites: where it is, and waiting for
 * it to play past a position.
 * @module
 */

import { expect, type Page } from '@playwright/test';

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
