/**
 * The local backend for the watch-together suite: `wrangler dev` in the local environment, at the
 * local `PUBLIC_BACKEND_ORIGIN` the end-to-end build is made with (`app/.env`), started by the
 * suite's configuration. Each test's room creations count as one network of their own, so the
 * backend's limit per network (5 rooms a minute) holds whatever the suite's pace.
 * @module
 */

import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import type { BrowserContext } from '@playwright/test';

/** The backend's origin, from the local configuration. */
export const BACKEND_ORIGIN = localBackendOrigin();

function localBackendOrigin(): string {
	const variables = parseEnv(readFileSync(new URL('../../.env', import.meta.url), 'utf8'));
	const origin = variables['PUBLIC_BACKEND_ORIGIN'];
	if (origin === undefined) throw new Error('app/.env sets no PUBLIC_BACKEND_ORIGIN');
	return new URL(origin).origin;
}

/**
 * A network address for one test: an address of the benchmarking range (198.18.0.0/15), which no
 * real client has.
 */
export function testNetwork(): string {
	return `198.${String(18 + randomInt(2))}.${String(randomInt(256))}.${String(randomInt(256))}`;
}

/**
 * Makes `context`'s room creations come from `network`, through the header Cloudflare sets on
 * every request (`CF-Connecting-IP`), which the backend counts its limits by. Added past the
 * page, as Cloudflare adds it.
 */
export async function routeRoomCreation(context: BrowserContext, network: string): Promise<void> {
	await context.route(`${BACKEND_ORIGIN}/v0/rooms`, async (route) => {
		await route.continue({
			headers: { ...route.request().headers(), 'cf-connecting-ip': network }
		});
	});
}
