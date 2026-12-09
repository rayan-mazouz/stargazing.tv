/**
 * Prepares the app's end-to-end suite: the fake stream host's media (`services/media.ts`).
 * @module
 */

import { prepareMedia } from './services/media.ts';

/** Playwright's global setup. */
export default async function globalSetup(): Promise<void> {
	await prepareMedia();
}
