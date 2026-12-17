/**
 * The accessibility pass (AGENTS.md, Accessibility; Input, focus and navigation): axe finds no
 * violation on any page of the app, in the light and the dark theme, nor with the title preview,
 * a confirmation or the screen-border setup open; every control the user can reach is 48 × 48
 * CSS pixels at least, on a phone and on a TV; with a remote, the arrows move a visible focus
 * through the home page into a title, and going back puts it back on the card it left, and
 * Left enters the sidebar at the current page's link, which Right leaves; Back
 * closes a confirmation and hands focus back to what opened it; clearing the library is
 * announced; with a keyboard, Tab reaches the header's controls with a visible focus. The player
 * is checked by `player-accessibility.e2e.ts`, which fakes the stream services.
 * @module
 */

import type { Page } from '@playwright/test';
import { expect, test } from './app-test.ts';
import { expectNoAxeViolations } from './axe.ts';

/** Every page of the app, with the text of its main heading. */
const PAGES = [
	{ path: '/', heading: 'Home' },
	{ path: '/all', heading: 'All' },
	{ path: '/movies', heading: 'Movies' },
	{ path: '/series', heading: 'Series' },
	{ path: '/anime', heading: 'Anime' },
	{ path: '/search', heading: 'Search' },
	{ path: '/search?query=dune', heading: 'Search' },
	{ path: '/movie/129', heading: 'Spirited Away' },
	{ path: '/series/105248', heading: 'Cyberpunk: Edgerunners' },
	{ path: '/series/105248/season/1', heading: 'Cyberpunk: Edgerunners' },
	{ path: '/person/137427', heading: 'Denis Villeneuve' },
	{ path: '/library', heading: 'Library' },
	{ path: '/downloads', heading: 'Downloads' },
	{ path: '/settings', heading: 'Settings' },
	{ path: '/together', heading: 'Watch together' },
	{ path: '/together/7KQ2M9XD', heading: 'Watch together' },
	{ path: '/no-such-page', heading: 'Page not found' }
] as const;

/** The smallest size of a target, in CSS pixels, either way. */
const MINIMUM_TARGET = 48;

/** Waits for the page's heading, and for every list on it to have loaded what it shows. */
async function settle(page: Page, heading: string): Promise<void> {
	await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(new RegExp(heading));
	await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
}

/**
 * The visible controls smaller than {@link MINIMUM_TARGET} either way, described. A control is
 * measured by the area that takes its presses: a switch's or a radio's label around its hidden
 * input, a slider's whole track around its thumb, and horizon-design's `hit-area`, a `::before`
 * that widens a small control to a touch target. Links inside running text are exempt, as WCAG's
 * target size is.
 */
async function smallTargets(page: Page): Promise<string[]> {
	return page.evaluate((minimum) => {
		const controls = document.querySelectorAll<HTMLElement>(
			'a[href], button, input, select, textarea, [role="slider"], [role="tab"], [role="switch"], [role="radio"], [role="checkbox"], [tabindex]:not([tabindex="-1"])'
		);
		const small: string[] = [];
		for (const control of controls) {
			if (control.closest('[inert], [hidden], [aria-hidden="true"]') !== null) continue;
			const target =
				(control instanceof HTMLInputElement ? control.closest('label') : null) ??
				(control.getAttribute('role') === 'slider'
					? control.closest<HTMLElement>('[data-part="control"]')
					: null) ??
				control;
			const box = target.getBoundingClientRect();
			if (box.width === 0 || box.height === 0) continue;
			const hitArea = target.matches('.hit-area')
				? getComputedStyle(target, '::before')
				: undefined;
			const width = Math.max(box.width, Number.parseFloat(hitArea?.width ?? '0') || 0);
			const height = Math.max(box.height, Number.parseFloat(hitArea?.height ?? '0') || 0);
			const style = getComputedStyle(control);
			if (style.visibility === 'hidden' || control.classList.contains('sr-only')) continue;
			if (control.matches('p a, li > p a')) continue;
			if (width < minimum || height < minimum) {
				const name = control.getAttribute('aria-label') ?? control.textContent.trim().slice(0, 40);
				small.push(
					`${control.tagName.toLowerCase()} "${name}" ${String(Math.round(width))}×${String(Math.round(height))}`
				);
			}
		}
		return small;
	}, MINIMUM_TARGET);
}

for (const colorScheme of ['light', 'dark'] as const) {
	test.describe(`${colorScheme} theme`, () => {
		test.use({ colorScheme });

		for (const { path, heading } of PAGES) {
			test(`${path} passes axe`, async ({ page }) => {
				await page.goto(path);
				await settle(page, heading);
				await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
				await expectNoAxeViolations(page);
			});
		}

		test('the title preview, and its hint, pass axe', async ({ page }) => {
			await page.goto('/');
			await settle(page, 'Home');
			const card = page.locator('main li a[href^="/movie/"]').first();
			await card.scrollIntoViewIfNeeded();
			await page.keyboard.press('Shift');
			await card.focus();
			await expect(page.getByText('Hold OK for more')).toBeVisible();
			await expectNoAxeViolations(page);
			// A held select opens the card's preview; a scroll still settling closes it.
			const preview = page.getByRole('dialog');
			await expect(async () => {
				await card.focus();
				await page.keyboard.down('Enter');
				await expect(preview).toBeVisible({ timeout: 2000 });
				await page.keyboard.up('Enter');
			}).toPass();
			await expect(preview.getByRole('link', { name: 'Play' })).toBeFocused();
			await expectNoAxeViolations(page);
		});

		test('the clear-library confirmation passes axe', async ({ page }) => {
			await page.goto('/settings');
			await settle(page, 'Settings');
			await page.getByRole('button', { name: 'Clear the library' }).click();
			await expect(page.getByRole('alertdialog')).toBeVisible();
			await expectNoAxeViolations(page);
		});

		test('the screen-border setup passes axe', async ({ page }) => {
			await page.goto('/settings');
			await settle(page, 'Settings');
			await page.getByRole('button', { name: 'Set up screen border' }).click();
			await expect(
				page
					.getByRole('dialog', { name: 'Set up the screen border' })
					.getByRole('slider', { name: 'Top' })
			).toBeFocused();
			await expectNoAxeViolations(page);
		});
	});
}

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

	for (const { path, heading } of PAGES) {
		test(`${path} has targets of 48 pixels at least`, async ({ page }) => {
			await page.goto(path);
			await settle(page, heading);
			expect(await smallTargets(page)).toEqual([]);
		});
	}
});

test.describe('on a TV', () => {
	test.use({ viewport: { width: 1920, height: 1080 } });

	for (const { path, heading } of PAGES) {
		test(`${path} has targets of 48 pixels at least`, async ({ page }) => {
			await page.goto(path);
			await settle(page, heading);
			expect(await smallTargets(page)).toEqual([]);
		});
	}
});

/**
 * The focused element, described by its link or else its name, and whether it shows a focus
 * indicator: an outline, or a ring
 * drawn as a box shadow. `undefined` when focus fell to the page itself.
 */
async function focused(page: Page): Promise<{ id: string; visible: boolean } | undefined> {
	return page.evaluate(() => {
		const element = document.activeElement;
		if (!(element instanceof HTMLElement) || element === document.body) return undefined;
		// A field's ring is drawn by its frame, around the input; a button in the frame (the search
		// field's) draws its own.
		const frame = element.matches('input, textarea') ? element.closest('[data-field-frame]') : null;
		const style = getComputedStyle(frame ?? element);
		const outline = style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0;
		const ring = style.boxShadow !== 'none';
		const label = element.getAttribute('aria-label') ?? element.textContent.trim().slice(0, 30);
		const href = element.getAttribute('href');
		return {
			id: href ?? `${element.tagName.toLowerCase()} "${label}"`,
			visible: outline || ring
		};
	});
}

/** Presses `key`, and checks focus then rests, visibly, on an element of the page. */
async function pressAndExpectVisibleFocus(page: Page, key: string): Promise<string> {
	await page.keyboard.press(key);
	await expect.poll(async () => (await focused(page))?.visible).toBe(true);
	const now = await focused(page);
	return now?.id ?? '';
}

test.describe('with a remote', () => {
	test.use({ viewport: { width: 1920, height: 1080 } });

	test('the arrows move a visible focus through the home page, into a title and back', async ({
		page
	}) => {
		await page.goto('/');
		await settle(page, 'Home');
		const seen = new Set<string>();
		for (let step = 0; step < 4; step++)
			seen.add(await pressAndExpectVisibleFocus(page, 'ArrowDown'));
		const beforeRight = await pressAndExpectVisibleFocus(page, 'ArrowDown');
		const afterRight = await pressAndExpectVisibleFocus(page, 'ArrowRight');
		expect(afterRight).not.toBe(beforeRight);
		expect(seen.size).toBeGreaterThan(1);

		const card = page.locator(':focus');
		await expect(card).toHaveAttribute('href', /^\/(movie|series)\//);
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\/(movie|series)\//);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await pressAndExpectVisibleFocus(page, 'ArrowDown');

		await page.goBack();
		await expect(page).toHaveURL('/');
		await expect.poll(async () => (await focused(page))?.id).toBe(afterRight);
		expect((await focused(page))?.visible).toBe(true);
	});

	test('Left enters the sidebar at the current page, and Right leaves it', async ({ page }) => {
		await page.goto('/movies');
		await settle(page, 'Movies');
		await pressAndExpectVisibleFocus(page, 'ArrowDown');
		expect(await pressAndExpectVisibleFocus(page, 'ArrowLeft')).toBe('/movies');
		expect(await pressAndExpectVisibleFocus(page, 'ArrowDown')).toBe('/series');
		await pressAndExpectVisibleFocus(page, 'ArrowRight');
		await expect
			.poll(() =>
				page.evaluate(() => document.activeElement?.closest('[data-side-navigation]') === null)
			)
			.toBe(true);
	});

	test('Back closes a confirmation and gives focus back to what opened it', async ({ page }) => {
		await page.goto('/settings');
		await settle(page, 'Settings');
		const trigger = page.getByRole('button', { name: 'Clear the library' });
		await trigger.focus();
		await page.keyboard.press('Enter');
		const dialog = page.getByRole('alertdialog');
		await expect(dialog).toBeVisible();
		await expect
			.poll(() => dialog.evaluate((element) => element.contains(document.activeElement)))
			.toBe(true);
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(trigger).toBeFocused();
	});

	test('clearing the library is announced', async ({ page }) => {
		await page.goto('/settings');
		await settle(page, 'Settings');
		await page.getByRole('button', { name: 'Clear the library' }).click();
		await page.getByRole('alertdialog').getByRole('button', { name: 'Clear library' }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Library cleared.' })).toBeAttached();
	});
});

test.describe('with a keyboard', () => {
	test('Tab reaches every control of the header with a visible focus', async ({ page }) => {
		await page.goto('/');
		await settle(page, 'Home');
		const reached: string[] = [];
		for (let step = 0; step < 12; step++)
			reached.push(await pressAndExpectVisibleFocus(page, 'Tab'));
		expect(reached).toEqual(expect.arrayContaining(['#content', '/downloads', '/settings']));
	});
});
