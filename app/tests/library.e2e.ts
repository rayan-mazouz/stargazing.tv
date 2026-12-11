/**
 * The library (AGENTS.md, Library): watch progress saved when playback pauses, the title page's
 * Resume, the player starting where it stopped with a Start over action, continue watching, the
 * watched marks of a movie and of an episode, the watchlist and the watched list, all kept on the
 * device across page loads.
 * @module
 */

import type { Page } from '@playwright/test';
import { expect, test } from './app-test.ts';
import { waitUntilStored } from './library-storage.ts';
import { playerPosition, waitForPlayback } from './player.ts';

/**
 * Plays Spirited Away, seeks a minute in with the keyboard, then pauses there, and waits until
 * its progress is stored.
 */
async function watchAMinute(page: Page): Promise<number> {
	await page.goto('/watch/movie/129');
	await waitForPlayback(page, 1);
	// From the picture, Right seeks forward by the seek step (10 s by default).
	for (let step = 0; step < 6; step++) await page.keyboard.press('ArrowRight');
	await waitForPlayback(page, 60);
	await page.keyboard.press('k');
	await expect
		.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => video.paused))
		.toBe(true);
	const stopped = await playerPosition(page);
	// Within 5 s of the position paused at: an earlier save while playing doesn't count.
	await waitUntilStored(page, 'progress', 'movie:129', { position: expect.closeTo(stopped, -1) });
	return stopped;
}

test('resumes a movie where it stopped, or starts it over', async ({ page }) => {
	const stopped = await watchAMinute(page);
	await page.goto('/movie/129');
	await page.getByRole('link', { name: 'Resume', exact: true }).click();
	await expect(page).toHaveURL('/watch/movie/129');
	// It starts a few seconds before the position saved.
	await waitForPlayback(page, stopped - 15);
	expect(await playerPosition(page)).toBeLessThan(stopped + 10);

	// The control bar's, shown with the pointer over the picture.
	await page.locator('[data-player-surface]').hover();
	await page.getByRole('button', { name: 'Start over' }).click();
	await expect.poll(() => playerPosition(page)).toBeLessThan(10);
});

test('lists a started movie in continue watching', async ({ page }) => {
	await watchAMinute(page);
	await page.goto('/library');
	const continueWatching = page.getByRole('region', { name: 'Continue watching' });
	await expect(
		continueWatching.getByRole('link', { name: /^\d+% watched Spirited Away/ })
	).toBeVisible();
});

test('marks a movie watched, into the watched list', async ({ page }) => {
	await page.goto('/movie/129');
	await page.getByRole('button', { name: 'Mark as watched' }).click();
	await expect(page.getByRole('button', { name: 'Mark as unwatched' })).toBeVisible();
	await waitUntilStored(page, 'progress', 'movie:129', { watched: true });
	await page.goto('/library');
	await expect(
		page.getByRole('region', { name: 'Watched' }).getByRole('link', { name: /^Spirited Away/ })
	).toBeVisible();
});

test('adds a movie to the watchlist', async ({ page }) => {
	await page.goto('/movie/129');
	await page.getByRole('button', { name: 'Add to watch later' }).click();
	await waitUntilStored(page, 'watchlist', 'movie:129', { title: { kind: 'movie', id: 129 } });
	await page.goto('/library');
	await expect(
		page.getByRole('region', { name: 'Watch later' }).getByRole('link', { name: /^Spirited Away/ })
	).toBeVisible();
});

test('marks an episode watched', async ({ page }) => {
	await page.goto('/series/105248');
	const episode = page.getByRole('button', { name: 'Episode 1 watched' });
	await expect(episode).toHaveAttribute('aria-pressed', 'false');
	await episode.click();
	await expect(episode).toHaveAttribute('aria-pressed', 'true');
	await waitUntilStored(page, 'progress', 'episode:105248:1:1', { watched: true });
	await page.reload();
	await expect(page.getByRole('button', { name: 'Episode 1 watched' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
});
