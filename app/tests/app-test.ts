/**
 * The Chromium suite's `test`: every page watched (`page-health.ts`), TMDB from its fixtures, the
 * clock set to the day they were recorded, and telescope's services and the stream proxy faked
 * (`services/`). A test changes what the
 * providers answer with `test.use({ streamServices })`, and releases a held provider with
 * `releaseProvider`.
 * @module
 */

import type { Page } from '@playwright/test';
import { recordedFixture } from '../src/lib/catalog/fixtures/recorded-fixtures.ts';
import { test as watched, expect } from './page-health.ts';
import { createStreamHost } from './services/stream-host.ts';
import { routeStreamProxy } from './services/stream-proxy-route.ts';
import {
	EVERY_PROVIDER,
	routeStreamServices,
	type ProviderName,
	type StreamServices
} from './services/stream-services.ts';

/** The fixtures this suite adds. */
interface AppFixtures {
	/** What telescope's services answer: every provider serving its stream by default. */
	readonly streamServices: StreamServices;
	/** Lets a held provider answer. */
	readonly releaseProvider: (provider: ProviderName) => void;
}

/**
 * Fakes what `page` reaches besides TMDB: the clock set to the day TMDB's fixtures were recorded,
 * the stream proxy and telescope's services answering as `services` says. Returns the function
 * that releases a held provider.
 */
export async function fakeServices(
	page: Page,
	services: StreamServices
): Promise<(provider: ProviderName) => void> {
	// "Today" is the day TMDB's fixtures were recorded: what is aired doesn't change with the day
	// the suite runs. Time then flows as usual.
	await page.clock.install({ time: `${recordedFixture('trending-movie').recordedOn}T12:00:00Z` });
	await routeStreamProxy(page.context(), createStreamHost());
	return routeStreamServices(page.context(), services);
}

/** Playwright's `test`, for the app's suite. */
export const test = watched.extend<AppFixtures>({
	streamServices: [{ providers: EVERY_PROVIDER }, { option: true }],
	releaseProvider: [
		async ({ page, health, streamServices }, use) => {
			// After `health`, whose refusal of every other request these routes take precedence over.
			expect(health.problems).toEqual([]);
			await use(await fakeServices(page, streamServices));
		},
		{ auto: true }
	]
});

export { expect };
