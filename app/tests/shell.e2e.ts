/**
 * End-to-end tests of the app's shell on every page that exists so far, in both themes: the page
 * renders with its heading and title, the theme follows the OS before the app starts, and axe
 * finds no accessibility violation.
 * @module
 */

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './page-health.ts';

const pages = [
	{ path: '/', heading: 'Home', title: 'stargazing.tv' },
	{ path: '/no-such-page', heading: 'Page not found', title: 'Page not found · stargazing.tv' }
] as const;

for (const colorScheme of ['light', 'dark'] as const) {
	test.describe(`${colorScheme} theme`, () => {
		test.use({ colorScheme });

		for (const { path, heading, title } of pages) {
			test(`${path} renders and passes axe`, async ({ page }) => {
				await page.goto(path);
				await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
				await expect(page.getByRole('banner').getByText('stargazing.tv')).toBeVisible();
				await expect(page).toHaveTitle(title);
				await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);

				const results = await new AxeBuilder({ page }).analyze();
				expect(results.violations).toEqual([]);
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

test('the not-found page leads back home', async ({ page }) => {
	await page.goto('/no-such-page');
	await page.getByRole('link', { name: 'Go to the home page' }).click();
	await expect(page).toHaveURL('/');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
});
