/**
 * Playback from the fake stream host (AGENTS.md, Streams and Player): the best playable stream
 * starts, HEVC and HDR variants this Chromium can't decode left out; the quality menu and a
 * manual choice; a stream that fails to play hands over to the next provider; PNG-wrapped
 * segments play; a slow provider doesn't hold the start back and joins the provider menu once it
 * answers; placeholders and a title nobody has end in their own message.
 * @module
 */

import type { Locator, Page } from '@playwright/test';
import { expect, test } from './app-test.ts';
import { playerPosition, waitForPlayback } from './player.ts';
import { EVERY_PROVIDER } from './services/stream-services.ts';

/** Checks the radio buttons of `group` are named `names`, in order. */
async function expectRadios(group: Locator, names: readonly string[]): Promise<void> {
	const radios = group.getByRole('radio');
	await expect(radios).toHaveCount(names.length);
	for (const [index, name] of names.entries()) {
		await expect(radios.nth(index)).toHaveAccessibleName(name);
	}
}

/** Opens the player's settings and returns them. */
async function openSettings(page: Page): Promise<Locator> {
	// Moving the pointer over the picture shows the controls.
	await page.locator('[data-player-surface]').hover();
	await page.getByRole('button', { name: 'Playback settings' }).click();
	return page.getByRole('dialog', { name: 'Playback settings' });
}

test('starts the best quality this device decodes, and switches quality in place', async ({
	page
}) => {
	await page.goto('/watch/movie/129');
	await waitForPlayback(page, 1);
	const settings = await openSettings(page);
	const quality = settings.getByRole('radiogroup', { name: 'Quality' });
	// Light's 2160p is HEVC in HDR, which this Chromium doesn't decode.
	await expectRadios(quality, ['1080p', '720p']);
	await expect(quality.getByRole('radio', { name: '1080p' })).toBeChecked();
	const provider = settings.getByRole('radiogroup', { name: 'Provider' });
	await expect(provider.getByRole('radio', { name: 'Light' })).toBeChecked();

	const before = await playerPosition(page);
	await quality.getByText('720p', { exact: true }).click();
	await expect(quality.getByRole('radio', { name: '720p' })).toBeChecked();
	await waitForPlayback(page, before + 1);
});

test.describe('when the first stream fails to play', () => {
	test.use({
		streamServices: {
			providers: {
				Light: { kind: 'stream', layout: 'light', host: 'failing.stream.test' },
				Nebula: { kind: 'stream', layout: 'nebula' },
				Polaris: { kind: 'notFound' }
			}
		}
	});

	test('the next provider takes over and says so', async ({ page }) => {
		await page.goto('/watch/movie/129');
		await expect(
			page.getByRole('paragraph').filter({ hasText: 'Now playing from Nebula' })
		).toBeVisible();
		await waitForPlayback(page, 1);
		const settings = await openSettings(page);
		await expect(
			settings.getByRole('radiogroup', { name: 'Provider' }).getByRole('radio', { name: 'Nebula' })
		).toBeChecked();
	});
});

test.describe('with PNG-wrapped segments only', () => {
	test.use({
		streamServices: {
			providers: {
				Light: { kind: 'notFound' },
				Nebula: { kind: 'error' },
				Polaris: { kind: 'stream', layout: 'polaris' }
			}
		}
	});

	test('plays them unwrapped', async ({ page }) => {
		await page.goto('/watch/movie/129');
		await waitForPlayback(page, 1);
		const settings = await openSettings(page);
		await expectRadios(settings.getByRole('radiogroup', { name: 'Provider' }), [
			'Light: not available',
			'Nebula: not available',
			'Polaris'
		]);
	});
});

test.describe('with a slow provider', () => {
	test.use({ streamServices: { providers: EVERY_PROVIDER, held: ['Polaris'] } });

	test("starts without it, since it can't beat the stream found, and lists it once it answers", async ({
		page,
		releaseProvider
	}) => {
		await page.goto('/watch/movie/129');
		await waitForPlayback(page, 1);
		const settings = await openSettings(page);
		const polaris = settings.getByRole('radiogroup', { name: 'Provider' }).getByRole('radio', {
			name: /^Polaris/
		});
		await expect(polaris).toHaveAccessibleName('Polaris: still looking');
		releaseProvider('Polaris');
		await expect(polaris).toHaveAccessibleName('Polaris');
		await expect(polaris).toBeEnabled();
	});
});

test.describe('with placeholders only', () => {
	test.use({
		streamServices: {
			providers: {
				Light: { kind: 'stream', layout: 'placeholder' },
				Nebula: { kind: 'notFound' },
				Polaris: { kind: 'stream', layout: 'placeholder' }
			}
		}
	});

	test('says the title is not out yet', async ({ page }) => {
		await page.goto('/watch/movie/129');
		await expect(
			page
				.getByRole('paragraph')
				.filter({ hasText: "This isn't available yet. Come back once it's out." })
		).toBeVisible();
	});
});

test.describe('when no provider has the title', () => {
	test.use({
		streamServices: {
			providers: {
				Light: { kind: 'notFound' },
				Nebula: { kind: 'notFound' },
				Polaris: { kind: 'notFound' }
			}
		}
	});

	test('says no stream was found', async ({ page }) => {
		await page.goto('/watch/movie/129');
		await expect(
			page.getByRole('paragraph').filter({ hasText: 'No stream was found for this.' })
		).toBeVisible();
	});
});
