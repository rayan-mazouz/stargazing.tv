/**
 * End-to-end tests of the website as Cloudflare Pages serves it: every page in English and
 * French, in both themes, renders with its heading, title and language and passes axe; the
 * language switcher; the theme switch; the download page's invite code, against a fake download
 * bucket serving the tests' release (`fixtures/release.json`), failing or not; the invite page with valid and
 * invalid room codes, and in the browser's language; the not-found page and its status; the
 * short links; and the response headers.
 * @module
 */

import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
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

/**
 * Chooses a theme with its button, and waits for the page to take it. The page is prerendered and a
 * click before it hydrates does nothing (the prerendered switch even shows "System" pressed), so
 * the click is repeated until the page's theme is the one expected; choosing a theme twice is the
 * same as choosing it once.
 */
async function chooseTheme(page: Page, button: Locator, theme: 'light' | 'dark'): Promise<void> {
	await expect(async () => {
		await button.click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', theme, { timeout: 2000 });
	}).toPass();
}

test.describe('the theme switch', () => {
	test.use({ colorScheme: 'dark' });

	test('applies the chosen theme, and keeps it on every page until the system is chosen again', async ({
		page
	}) => {
		const html = page.locator('html');
		await page.goto('/');
		await expect(html).toHaveAttribute('data-theme', 'dark');
		const light = page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Light' });
		await chooseTheme(page, light, 'light');
		await expect(light).toHaveAttribute('aria-pressed', 'true');
		await expect(page.locator('meta[name="theme-color"]')).toHaveCount(1);

		await page.goto('/fr/download');
		await expect(html).toHaveAttribute('data-theme', 'light');
		await chooseTheme(
			page,
			page.getByRole('group', { name: 'Thème' }).getByRole('button', { name: 'Système' }),
			'dark'
		);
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

/** The fake bucket's app path, and the address of its release's builds. */
const APP_PATH = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const BUILDS = `https://download.stargazing.tv/${APP_PATH}/${releaseFixture.release}`;

/** The pointer of the invite code `STARGAZING2026`: `printf STARGAZING2026 | sha256sum`. */
const POINTER_PATH =
	'/invite/ed14e6455e47b29a3592161154887ebc915bfe7097bc4eef8436ab1e7d1495e1.json';

/**
 * Serves the download bucket as R2 would, from the pointer of `STARGAZING2026` and the tests'
 * release (none with `release: false`), with the bucket's CORS header for the website. Returns
 * the addresses the page asked for.
 */
async function fakeBucket(page: Page, { release = true } = {}): Promise<string[]> {
	const requests: string[] = [];
	await page.route('https://download.stargazing.tv/**', async (route) => {
		const url = new URL(route.request().url());
		requests.push(url.href);
		const files: Record<string, unknown> = {
			[POINTER_PATH]: { format: 'stargazing-invite', version: 0, appPath: APP_PATH },
			...(release ? { [`/${APP_PATH}/release.json`]: releaseFixture } : {})
		};
		const file = files[url.pathname];
		await route.fulfill({
			status: file === undefined ? 404 : 200,
			headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
			body: file === undefined ? '' : JSON.stringify(file)
		});
	});
	return requests;
}

test.describe('the download page', () => {
	test.use({ locale: 'en-US' });

	test('shows no build before the code, then every build of the release and how to install', async ({
		page
	}) => {
		const requests = await fakeBucket(page);
		await page.goto('/download');
		const allPlatforms = page.getByRole('region', { name: 'All platforms' });
		await expect(page.getByText(/select “More info”, then “Run anyway”/)).toBeVisible();
		await expect(allPlatforms.getByRole('link')).toHaveCount(0);

		await page.getByLabel('Invite code').fill(' stargazing-2026 ');
		await page.getByRole('button', { name: 'Show the downloads' }).click();
		await expect(page.getByRole('status')).toHaveText('Version 1.4.0: the downloads are below.');
		await expect(allPlatforms.getByRole('link')).toHaveCount(releaseFixture.builds.length);
		for (const build of releaseFixture.builds) {
			await expect(allPlatforms.locator(`a[href="${BUILDS}/${build.file}"]`)).toHaveCount(1);
		}
		await expect(
			page.getByRole('region', { name: 'Android' }).getByRole('link', { name: /^APK/ })
		).toHaveAttribute('href', `${BUILDS}/stargazing-1.4.0.apk`);
		await expect(page.getByText(/Privacy & Security, and select “Open Anyway”/)).toBeVisible();
		await expect(page.getByText(/install a downloader app from the Play Store/)).toBeVisible();
		await expect(page.getByLabel('Link to the downloads')).toHaveValue(
			'https://stargazing.tv/download#code=STARGAZING2026'
		);

		// Only the code's SHA-256 reaches the bucket, never the code.
		expect(requests.map((url) => new URL(url).pathname)).toEqual([
			POINTER_PATH,
			`/${APP_PATH}/release.json`
		]);
		expect(requests.join()).not.toMatch(/2026/);

		const results = await new AxeBuilder({ page }).analyze();
		expect(results.violations).toEqual([]);
	});

	test('refuses a wrong code, and an empty one', async ({ page }) => {
		await fakeBucket(page);
		await page.goto('/download');
		const code = page.getByLabel('Invite code');
		await page.getByRole('button', { name: 'Show the downloads' }).click();
		await expect(page.getByRole('status')).toHaveText(
			'An invite code is 8 to 64 letters and digits: check the one you typed.'
		);
		await code.fill('not the code');
		await code.press('Enter');
		await expect(page.getByRole('status')).toHaveText(
			"This invite code doesn't work. Check it, or ask the person who gave it to you."
		);
		await expect(code).toHaveAttribute('aria-invalid', 'true');
		await expect(page.getByRole('link', { name: /^APK/ })).toHaveCount(0);
	});

	test('says the first release is coming when the code works before it', async ({ page }) => {
		await fakeBucket(page, { release: false });
		await page.goto('/download');
		await page.getByLabel('Invite code').fill('STARGAZING2026');
		await page.getByRole('button', { name: 'Show the downloads' }).click();
		await expect(page.getByText('The first release is coming soon')).toBeVisible();
		await expect(page.getByRole('link', { name: /^APK/ })).toHaveCount(0);
	});

	test('opens the downloads from a link carrying the code, its platform first', async ({
		page
	}) => {
		await fakeBucket(page);
		await page.goto('/fr/download#code=stargazing-2026&platform=android');
		await expect(page.getByLabel("Code d'invitation")).toHaveValue('stargazing-2026');
		const suggested = page.getByRole('region', { name: 'Pour votre appareil' });
		await expect(suggested.getByRole('link', { name: /^APK/ })).toHaveAttribute(
			'href',
			`${BUILDS}/stargazing-1.4.0.apk`
		);
		await expect(page.getByLabel('Lien vers les téléchargements')).toHaveValue(
			'https://stargazing.tv/fr/download#code=STARGAZING2026'
		);
	});

	test('says when the downloads are unreachable or unavailable, then shows them once they answer', async ({
		page
	}) => {
		await fakeBucket(page);
		let failure: 'network' | 'status' | 'invalid' | undefined = 'network';
		// Registered last, so it answers first; it hands the bucket's requests on once healed.
		await page.route('https://download.stargazing.tv/**', async (route) => {
			const headers = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
			if (failure === 'network') await route.abort('internetdisconnected');
			else if (failure === 'status') await route.fulfill({ status: 503, headers, body: '' });
			else if (failure === 'invalid') {
				await route.fulfill({ status: 200, headers, body: '{"format":"something else"}' });
			} else await route.fallback();
		});
		await page.goto('/download');
		const code = page.getByLabel('Invite code');
		const submit = page.getByRole('button', { name: 'Show the downloads' });
		await code.fill('STARGAZING2026');

		await submit.click();
		await expect(page.getByRole('status')).toHaveText(
			"The downloads can't be reached. Check your connection, then try again."
		);
		await expect(code).not.toHaveAttribute('aria-invalid', 'true');
		for (const unavailable of ['status', 'invalid'] as const) {
			failure = unavailable;
			await submit.click();
			await expect(page.getByRole('status')).toHaveText(
				'The downloads are unavailable right now. Try again later.'
			);
		}
		await expect(page.getByRole('link', { name: /^APK/ })).toHaveCount(0);

		failure = undefined;
		await submit.click();
		await expect(page.getByRole('status')).toHaveText('Version 1.4.0: the downloads are below.');
		await expect(page.getByRole('region', { name: 'All platforms' }).getByRole('link')).toHaveCount(
			releaseFixture.builds.length
		);
	});

	test('reads a code from a link opened on the page already shown', async ({ page }) => {
		await fakeBucket(page);
		await page.goto('/download');
		await page.evaluate(() => {
			location.hash = 'code=STARGAZING2026';
		});
		await expect(page.getByRole('status')).toHaveText('Version 1.4.0: the downloads are below.');
	});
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
		await page.getByRole('link', { name: 'Go to the downloads' }).click();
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

test('the App Links statement names the Android app and its release key', async ({ request }) => {
	const response = await request.get('/.well-known/assetlinks.json', { maxRedirects: 0 });
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toMatch(/^application\/json/);
	expect(await response.json()).toEqual([
		{
			relation: ['delegate_permission/common.handle_all_urls'],
			target: {
				namespace: 'android_app',
				package_name: 'tv.stargazing.app',
				sha256_cert_fingerprints: [
					'67:A2:08:81:08:C6:B0:A9:EA:06:D6:65:11:8A:C7:67:6B:CF:E7:17:ED:50:B5:53:01:17:81:19:33:42:5A:9A'
				]
			}
		}
	]);
});

test('the short links open the download page at their platform', async ({ request }) => {
	const expected = {
		'/apk': '/download#platform=android',
		'/android': '/download#platform=android',
		'/windows': '/download#platform=windows',
		'/mac': '/download#platform=macos',
		'/linux': '/download#platform=linux'
	};
	for (const [path, target] of Object.entries(expected)) {
		const response = await request.get(path, { maxRedirects: 0 });
		expect(response.status()).toBe(302);
		expect(response.headers()['location']).toBe(target);
	}
});

test('a short link brings the code field forward', async ({ page }) => {
	await page.goto('/apk');
	await expect(page).toHaveURL('/download#platform=android');
	await expect(page.getByLabel('Invite code')).toBeFocused();
});

test('the skip link moves focus to the main content', async ({ page }) => {
	await page.goto('/');
	await page.keyboard.press('Tab');
	await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.locator('main')).toBeFocused();
});
