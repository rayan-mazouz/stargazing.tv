/**
 * The Chromium suite's `test`: every page watched (`page-health.ts`), TMDB from its fixtures, and
 * telescope's services and the stream proxy faked (`services/`). A test changes what the
 * providers answer with `test.use({ streamServices })`, and releases a held provider with
 * `releaseProvider`.
 * @module
 */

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

/** Playwright's `test`, for the app's suite. */
export const test = watched.extend<AppFixtures>({
	streamServices: [{ providers: EVERY_PROVIDER }, { option: true }],
	releaseProvider: [
		async ({ page, health, streamServices }, use) => {
			// After `health`, whose refusal of every other request these routes take precedence over.
			expect(health.problems).toEqual([]);
			await routeStreamProxy(page.context(), createStreamHost());
			await use(await routeStreamServices(page.context(), streamServices));
		},
		{ auto: true }
	]
});

export { expect };
