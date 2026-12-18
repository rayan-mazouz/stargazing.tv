/**
 * End-to-end tests of the app's shell, in both themes: the home and not-found pages render with
 * their heading and title, the theme follows the OS before the app starts, the skip link and the
 * not-found page's way home work. axe checks every page in `accessibility.e2e.ts`.
 * @module
 */

import { expect, test } from './page-health.ts';

const pages = [
	{ path: '/', heading: 'Home', title: 'stargazing.tv' },
	{ path: '/no-such-page', heading: 'Page not found', title: 'Page not found · stargazing.tv' }
] as const;

for (const colorScheme of ['light', 'dark'] as const) {
	test.describe(`${colorScheme} theme`, () => {
		test.use({ colorScheme });

		for (const { path, heading, title } of pages) {
			test(`${path} renders`, async ({ page }) => {
				await page.goto(path);
				await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
				// The wordmark tops the sidebar on a wide window, or shows in the header.
				await expect(page.getByText('stargazing.tv', { exact: true })).toBeVisible();
				await expect(page).toHaveTitle(title);
				await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
			});
		}
	});
}

test('the skip link moves focus to the main content', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
	await page.keyboard.press('Tab');
	const skipLink = page.getByRole('link', { name: 'Skip to content' });
	await expect(skipLink).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.locator('main')).toBeFocused();
});

test('a chosen theme overrides the OS before the first paint', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'dark' });
	await page.addInitScript(() => {
		localStorage.setItem('horizon-theme', 'light');
	});
	await page.goto('/');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test.describe('on the first start', () => {
	test.use({ welcomed: false });

	test('the welcome screen chooses the look, the languages, the content, starts, and stays gone', async ({
		page
	}) => {
		await page.goto('/');
		const welcome = page.getByRole('dialog', { name: 'Welcome' });
		await expect(welcome).toBeVisible();
		// Nothing is focused before any input, so no focus ring shows unasked.
		await expect(page.locator('body')).toBeFocused();
		await expect(welcome.getByRole('button', { name: 'Set up screen border' })).toBeVisible();
		await welcome.getByText('Sakura', { exact: true }).click();
		await expect(page.locator('html')).toHaveAttribute('data-colour-theme', 'sakura');
		await welcome.getByRole('button', { name: 'Next' }).click();
		const languages = page.getByRole('dialog', { name: 'Your languages' });
		await expect(languages.getByText('Audio language')).toBeVisible();
		// The step's first choice takes the focus, with no ring after a click.
		const focused = page.locator(':focus');
		await expect(focused).toHaveCount(1);
		expect(await languages.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(
			true
		);
		expect(await focused.evaluate((element) => element.matches(':focus-visible'))).toBe(false);
		await expect(languages.getByRole('radiogroup', { name: 'Anime audio' })).toBeVisible();
		await expect(languages.getByRole('combobox', { name: 'Anime subtitles' })).toHaveText(
			/English/
		);
		await languages.getByRole('button', { name: 'Next' }).click();
		const content = page.getByRole('dialog', { name: 'What to show' });
		// Back goes to the step before, then forward again.
		await page.keyboard.press('Escape');
		await expect(languages).toBeVisible();
		await languages.getByRole('button', { name: 'Next' }).click();
		const adult = content.getByRole('switch', { name: 'Show adult titles' });
		await expect(adult).not.toBeChecked();
		await content.getByText('Show adult titles').click();
		await expect(adult).toBeChecked();
		await content.getByRole('button', { name: 'Start watching' }).click();
		await expect(content).toHaveCount(0);
		await page.reload();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
		await expect(page.getByRole('dialog', { name: 'Welcome' })).toHaveCount(0);
		await expect(page.locator('html')).toHaveAttribute('data-colour-theme', 'sakura');
	});

	test("a first key press shows the screen-border setup, then the welcome screen's first choice", async ({
		page
	}) => {
		await page.goto('/');
		const welcome = page.getByRole('dialog', { name: 'Welcome' });
		await expect(welcome).toBeVisible();
		await page.keyboard.press('ArrowDown');
		const setup = page.getByRole('dialog', { name: 'Set up the screen border' });
		await expect(setup.getByRole('slider').first()).toBeFocused();
		// Back closes the setup alone: the welcome screen stays for its choices.
		await page.keyboard.press('Escape');
		await expect(setup).toHaveCount(0);
		await expect(welcome).toBeVisible();
		await expect
			.poll(() => welcome.evaluate((dialog) => dialog.contains(document.activeElement)))
			.toBe(true);
	});
});

test('the not-found page leads back home', async ({ page }) => {
	await page.goto('/no-such-page');
	await page.getByRole('link', { name: 'Go to the home page' }).click();
	await expect(page).toHaveURL('/');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
});
