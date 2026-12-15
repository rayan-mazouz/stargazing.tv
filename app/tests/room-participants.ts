/**
 * Participants of a watch-together room in the end-to-end suite: each its own app, in a browser
 * context of its own (its own IndexedDB, its own player), watched and faked as the suite's every
 * page is (`app-test.ts`), against the local backend (`services/backend.ts`). The test's `page`
 * is the first participant; `participant` opens another. Every participant's problems fail the
 * test, and their contexts close with it.
 * @module
 */

import { devices, type Page } from '@playwright/test';
import { expect, fakeServices, test as appTest } from './app-test.ts';
import { watchPage, type PageHealth } from './page-health.ts';
import { routeRoomCreation, testNetwork } from './services/backend.ts';
import { skipWelcome } from './welcome.ts';

/** The fixtures this suite adds. */
interface RoomFixtures {
	/** The network the test's room creations come from. */
	readonly network: string;
	/** Opens another participant's app, on an empty page. */
	readonly participant: () => Promise<Page>;
}

/** Playwright's `test`, for the watch-together suite. */
export const test = appTest.extend<RoomFixtures>({
	network: [
		async ({ page }, use) => {
			const network = testNetwork();
			await routeRoomCreation(page.context(), network);
			await use(network);
		},
		{ auto: true }
	],
	participant: async ({ browser, network, streamServices }, use, testInfo) => {
		const opened: { readonly page: Page; readonly health: PageHealth }[] = [];
		const { baseURL } = testInfo.project.use;
		await use(async () => {
			const context = await browser.newContext({
				...devices['Desktop Chrome'],
				...(baseURL === undefined ? {} : { baseURL })
			});
			const page = await context.newPage();
			const health = await watchPage(page);
			await skipWelcome(page);
			await fakeServices(page, streamServices);
			await routeRoomCreation(context, network);
			opened.push({ page, health });
			return page;
		});
		for (const { page, health } of opened) {
			await page.context().close();
			expect(health.problems).toEqual([]);
		}
	}
});

export { expect };
