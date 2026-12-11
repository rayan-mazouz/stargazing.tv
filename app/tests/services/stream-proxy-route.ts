/**
 * The stream proxy, for the Chromium suite, where no shell serves it: a route on the app's own
 * `/stream?url=…` that applies the proxies' URL rules (`@stargazing/stream-proxy`), sends the
 * fake stream host the playback headers and the `Range` the page asked for, and passes its answer
 * back. The desktop suite runs the shell's real proxy instead.
 * @module
 */

import type { BrowserContext } from '@playwright/test';
import { strictStreamUrl } from '@stargazing/stream-proxy/stream-url';
import { PLAYBACK_HEADERS } from '@stargazing/telescope';
import type { StreamHost } from './stream-host.ts';

/** Serves the stream proxy's path on the page's local origin from `host`. */
export async function routeStreamProxy(context: BrowserContext, host: StreamHost): Promise<void> {
	await context.route(
		(url) => url.hostname === 'localhost' && url.pathname === '/stream',
		async (route) => {
			const request = route.request();
			const target = new URL(request.url()).searchParams.get('url');
			const strict = target === null ? undefined : strictStreamUrl(target);
			if (request.method() !== 'GET' || strict?.ok !== true) {
				await route.fulfill({ status: 400 });
				return;
			}
			const answer = host(new URL(strict.value), {
				origin: PLAYBACK_HEADERS.Origin,
				referer: PLAYBACK_HEADERS.Referer,
				range: (await request.headerValue('range')) ?? undefined
			});
			await route.fulfill({ status: answer.status, headers: answer.headers, body: answer.body });
		}
	);
}
