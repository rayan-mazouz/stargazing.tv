/**
 * A Playwright fixture that watches a page for what must never happen on the website: a content
 * security policy violation, an uncaught exception, or an error logged to the console (a
 * malformed response header included). Every end-to-end test uses it, so any of them fails the
 * test that caused it.
 * @module
 */

import { test as base, expect } from '@playwright/test';

/** Problems seen on the page, checked to be empty after each test. */
interface PageHealth {
	readonly problems: string[];
}

/** Playwright's `test`, with every page watched for policy violations and errors. */
export const test = base.extend<{ health: PageHealth }>({
	health: [
		async ({ page }, use) => {
			const problems: string[] = [];
			page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
			page.on('console', (message) => {
				if (message.type() !== 'error') return;
				// Chromium logs a 404: the not-found page's own, and the download bucket's for a wrong
				// invite code or before the first release, which the download page expects.
				if (
					message.text().startsWith('Failed to load resource') &&
					(message.location().url === page.url() ||
						message.location().url.startsWith('https://download.stargazing.tv/'))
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
			await use({ problems });
			expect(problems).toEqual([]);
		},
		{ auto: true }
	]
});

export { expect };
