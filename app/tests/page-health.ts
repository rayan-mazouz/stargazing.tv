/**
 * A Playwright fixture that watches a page for what must never happen in the app: a content
 * security policy violation, an uncaught exception, an error logged to the console, or a request
 * to a live service. TMDB answers from its recorded fixtures (`tmdb-fixtures.ts`); every other
 * request off the local server is refused and reported. Every end-to-end test uses it, so any of
 * them fails the test that caused it.
 * @module
 */

import { test as base, expect, type Page } from '@playwright/test';
import { routeTmdbFixtures } from './tmdb-fixtures.ts';
import { skipWelcome } from './welcome.ts';

/**
 * Whether a failed request is one a test provokes: a path the app doesn't know (a 404 document
 * in `vite preview`; the shells serve the app), or an error of a faked service (the stream proxy,
 * telescope's APIs, TMDB), which the suites answer on purpose.
 */
function expectedFailure(page: Page, url: string): boolean {
	if (url === page.url()) return true;
	const { hostname, pathname } = new URL(url);
	return (
		(hostname === 'localhost' && pathname === '/stream') ||
		hostname.endsWith('.wing.st') ||
		hostname === 'api.themoviedb.org'
	);
}

/** Problems seen on the page, checked to be empty after each test. */
export interface PageHealth {
	readonly problems: string[];
}

/**
 * Starts watching `page`: TMDB answered from its fixtures, every other live request refused, and
 * every problem recorded in the returned list.
 */
export async function watchPage(page: Page): Promise<PageHealth> {
	const problems: string[] = [];
	// Routes registered later take precedence: the fakes answer before this refusal.
	await page.context().route(/^(?!http:\/\/localhost[:/])[a-z]+:\/\//, async (route) => {
		problems.push(`live request: ${route.request().url()}`);
		await route.abort('blockedbyclient');
	});
	await routeTmdbFixtures(page.context());
	page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
	page.on('console', (message) => {
		if (message.type() !== 'error') return;
		if (
			message.text().startsWith('Failed to load resource') &&
			expectedFailure(page, message.location().url)
		)
			return;
		problems.push(`console: ${message.text()}`);
	});
	await page.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (event) => {
			// eslint-disable-next-line no-console -- reports the violation to the console listener above
			console.error(`policy violation: ${event.violatedDirective} ${event.blockedURI}`);
		});
	});
	return { problems };
}

/**
 * Playwright's `test`, with every page watched for policy violations and errors, and started as an
 * installation that has seen the welcome screen unless a test sets `welcomed` to `false`.
 */
export const test = base.extend<{ health: PageHealth; welcomed: boolean; welcome: undefined }>({
	welcomed: [true, { option: true }],
	welcome: [
		async ({ page, welcomed }, use) => {
			if (welcomed) await skipWelcome(page);
			await use(undefined);
		},
		{ auto: true }
	],
	health: [
		async ({ page }, use) => {
			const health = await watchPage(page);
			await use(health);
			expect(health.problems).toEqual([]);
		},
		{ auto: true }
	]
});

export { expect };
