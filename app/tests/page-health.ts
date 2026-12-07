/**
 * A Playwright fixture that watches a page for what must never happen in the app: a content
 * security policy violation, an uncaught exception, or an error logged to the console. Every
 * end-to-end test uses it, so any of them fails the test that caused it.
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
				// A path the app doesn't know is a 404 document in `vite preview`; the shells serve the app.
				if (
					message.text().startsWith('Failed to load resource') &&
					message.location().url === page.url()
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
