/**
 * End-to-end tests of the website as Cloudflare Pages serves it: every page in English and
 * French, in both themes, renders with its heading, title and language and passes axe; the
 * language switcher; the download page with the tests' release (`fixtures/release.json`, which
 * `just build` builds the website with); the invite page with valid and
 * invalid room codes, and in the browser's language; the not-found page and its status; the
 * short links; and the response headers.
 * @module
 */

import AxeBuilder from '@axe-core/playwright';
import releaseFixture from './fixtures/release.json' with { type: 'json' };
import { expect, test } from './page-health.ts';

/** A room code, as the backend draws it, and in the grouped form the invite page shows. */
const CODE = '7KQ2M9XD';
const DISPLAYED_CODE = '7KQ2-M9XD';

const pages = [
	{
		path: '/',
		lang: 'en',
		heading: 'Movies, series and anime. Free, with no account.',
		title: 'stargazing.tv'
	},
	{
		path: '/fr',
		lang: 'fr',
		heading: 'Films, séries et animes. Gratuit, sans compte.',
		title: 'stargazing.tv'
	},
	{
		path: '/download',
		lang: 'en',
		heading: 'Download stargazing.tv',
		title: 'Download · stargazing.tv'
	},
	{
		path: '/fr/download',
		lang: 'fr',
		heading: 'Télécharger stargazing.tv',
		title: 'Télécharger · stargazing.tv'
	},
	{
		path: `/together/${CODE}`,
		lang: 'en',
		heading: "You're invited to watch together",
		title: 'Invitation · stargazing.tv'
	},
	{
		path: `/fr/together/${CODE}`,
		lang: 'fr',
		heading: 'On vous invite à regarder ensemble',
		title: 'Invitation · stargazing.tv'
	},
	{
		path: '/no-such-page',
		lang: 'en',
		heading: 'Page not found',
		title: 'Page not found · stargazing.tv'
	},
	{
		path: '/fr/no-such-page',
		lang: 'fr',
		heading: 'Page introuvable',
		title: 'Page introuvable · stargazing.tv'
	}
] as const;

for (const colorScheme of ['light', 'dark'] as const) {
	test.describe(`${colorScheme} theme`, () => {
		test.use({ colorScheme, locale: 'en-US' });

		for (const { path, lang, heading, title } of pages) {
			test(`${path} renders and passes axe`, async ({ page }) => {
				await page.goto(path);
				await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
				await expect(page).toHaveTitle(title);
				await expect(page.locator('html')).toHaveAttribute('lang', lang);
				await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
				await expect(page.getByRole('link', { name: 'stargazing.tv' }).first()).toBeVisible();

				const results = await new AxeBuilder({ page }).analyze();
				expect(results.violations).toEqual([]);
			});
		}
	});
}

test('every page links to its translation', async ({ page }) => {
	await page.goto('/download');
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		'href',
		'https://stargazing.tv/download'
	);
	await expect(page.locator('link[hreflang="en"]')).toHaveAttribute(
		'href',
		'https://stargazing.tv/download'
	);
	await expect(page.locator('link[hreflang="fr"]')).toHaveAttribute(
		'href',
		'https://stargazing.tv/fr/download'
	);
	await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute(
		'href',
		'https://stargazing.tv/download'
	);
});

test('the language switcher leads to the same page in the other language, and back', async ({
	page
}) => {
	await page.goto('/download');
	await page.getByRole('banner').getByRole('link', { name: 'Français' }).click();
	await expect(page).toHaveURL('/fr/download');
	await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Télécharger stargazing.tv');

	await page.getByRole('banner').getByRole('link', { name: 'English' }).click();
	await expect(page).toHaveURL('/download');
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test.describe('the theme switch', () => {
	test.use({ colorScheme: 'dark' });

	test('applies the chosen theme, and keeps it on every page until the system is chosen again', async ({
		page
	}) => {
		const html = page.locator('html');
		await page.goto('/');
		await expect(html).toHaveAttribute('data-theme', 'dark');
		const light = page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Light' });
		await light.click();
		await expect(light).toHaveAttribute('aria-pressed', 'true');
		await expect(html).toHaveAttribute('data-theme', 'light');
		await expect(page.locator('meta[name="theme-color"]')).toHaveCount(1);

		await page.goto('/fr/download');
		await expect(html).toHaveAttribute('data-theme', 'light');
		await page
			.getByRole('group', { name: 'Thème' })
			.getByRole('button', { name: 'Système' })
			.click();
		await expect(html).toHaveAttribute('data-theme', 'dark');
		await expect(page.locator('meta[name="theme-color"]')).toHaveCount(2);
		await page.reload();
		await expect(html).toHaveAttribute('data-theme', 'dark');
	});
});

test('the links between pages stay in the page language', async ({ page }) => {
	await page.goto('/fr');
	await page.getByRole('link', { name: "Télécharger l'app" }).first().click();
	await expect(page).toHaveURL('/fr/download');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Télécharger stargazing.tv');
	await page.getByRole('banner').getByRole('link', { name: 'stargazing.tv' }).click();
	await expect(page).toHaveURL('/fr');
});

test('the download page lists every build of the release, and how to install', async ({ page }) => {
	const releases = 'https://download.stargazing.tv/1.4.0';
	await page.goto('/download');
	await expect(page.getByText('Version 1.4.0')).toBeVisible();
	const allPlatforms = page.getByRole('region', { name: 'All platforms' });
	await expect(allPlatforms.getByRole('link')).toHaveCount(releaseFixture.builds.length);
	for (const build of releaseFixture.builds) {
		await expect(allPlatforms.locator(`a[href="${releases}/${build.file}"]`)).toHaveCount(1);
	}
	await expect(
		page.getByRole('region', { name: 'Android' }).getByRole('link', { name: /^APK/ })
	).toHaveAttribute('href', `${releases}/stargazing-1.4.0.apk`);
	await expect(page.getByText(/select “More info”, then “Run anyway”/)).toBeVisible();
	await expect(page.getByText(/Privacy & Security, and select “Open Anyway”/)).toBeVisible();
	await expect(page.getByText(/install a downloader app from the Play Store/)).toBeVisible();
});

test.describe('the invite page', () => {
	test.use({ locale: 'en-US' });

	for (const written of [CODE, DISPLAYED_CODE, '7kq2-m9xd']) {
		test(`reads the code ${written}`, async ({ page }) => {
			await page.goto(`/together/${written}`);
			await expect(page.getByText(DISPLAYED_CODE, { exact: true })).toBeVisible();
			await expect(page.getByRole('link', { name: 'Open in the app' })).toHaveAttribute(
				'href',
				`stargazing://together/${CODE}`
			);
			await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
		});
	}

	test('reads the look-alike letters as Crockford base32 does', async ({ page }) => {
		await page.goto('/together/IL00-M9XD');
		await expect(page.getByText('1100-M9XD', { exact: true })).toBeVisible();
	});

	for (const invalid of ['7KQ2-M9XU', '7KQ2-M9X', '7KQ2-M9XD-4TJR', 'no_code']) {
		test(`shows the not-found page for the code ${invalid}`, async ({ page }) => {
			await page.goto(`/together/${invalid}`);
			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
		});
	}

	test('copies the room code', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await page.goto(`/together/${CODE}`);
		await page.getByRole('button', { name: 'Copy the room code' }).click();
		await expect(page.getByRole('button', { name: 'Room code copied' })).toBeVisible();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(DISPLAYED_CODE);
	});

	test('links to the downloads in the page language', async ({ page }) => {
		await page.goto(`/together/${CODE}`);
		await page.getByRole('link', { name: 'All downloads' }).click();
		await expect(page).toHaveURL('/download');
	});
});

test.describe('an invite opened in a browser that prefers French', () => {
	test.use({ locale: 'fr-FR' });

	test('moves to the French invite', async ({ page }) => {
		await page.goto(`/together/${CODE}`);
		await expect(page).toHaveURL(`/fr/together/${CODE}`);
		await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(
			'On vous invite à regarder ensemble'
		);
	});

	test('stays in English once the visitor picks English', async ({ page }) => {
		await page.goto(`/together/${CODE}`);
		await page.getByRole('banner').getByRole('link', { name: 'English' }).click();
		await expect(page).toHaveURL(`/together/${CODE}`);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(
			"You're invited to watch together"
		);
	});
});

test('an unknown address gets the not-found page with the status 404', async ({ page }) => {
	const response = await page.goto('/fr/nothing/here');
	expect(response?.status()).toBe(404);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page introuvable');
	await page.getByRole('link', { name: "Aller à l'accueil" }).click();
	await expect(page).toHaveURL('/fr');
});

test('every page comes with the security headers', async ({ page }) => {
	for (const path of ['/', '/download', `/together/${CODE}`, '/no-such-page']) {
		const response = await page.goto(path);
		const headers = response?.headers() ?? {};
		expect(headers['content-security-policy']).toBe("frame-ancestors 'none'");
		expect(headers['x-content-type-options']).toBe('nosniff');
		expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
		expect(headers['cross-origin-opener-policy']).toBe('same-origin');
		expect(headers['strict-transport-security']).toBe('max-age=63072000; includeSubDomains');
		expect(headers['permissions-policy']).toMatch(/^accelerometer=\(\), /);
	}
});

test('the short links lead to the latest builds and to the download page', async ({ request }) => {
	const releases = `https://download.stargazing.tv/${releaseFixture.release}`;
	const expected = {
		'/apk': `${releases}/stargazing-1.4.0.apk`,
		'/android': `${releases}/stargazing-1.4.0.apk`,
		'/windows': `${releases}/stargazing-1.4.0-windows-setup.exe`,
		'/mac': '/download#macos',
		'/linux': '/download#linux'
	};
	for (const [path, target] of Object.entries(expected)) {
		const response = await request.get(path, { maxRedirects: 0 });
		expect(response.status()).toBe(302);
		expect(response.headers()['location']).toBe(target);
	}
});

test('the skip link moves focus to the main content', async ({ page }) => {
	await page.goto('/');
	await page.keyboard.press('Tab');
	await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.locator('main')).toBeFocused();
});
