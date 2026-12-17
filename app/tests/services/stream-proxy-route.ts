/**
 * The stream proxy, for the Chromium suite, where no shell serves it: a route on the app's own
 * `/stream?url=…&headers=…` that applies the proxies' URL rules (`@stargazing/stream-proxy`), sends
 * the fake stream host the playback headers of the set named and the `Range` the page asked for,
 * and passes its answer
 * back. The desktop suite runs the shell's real proxy instead.
 * @module
 */

import type { BrowserContext } from '@playwright/test';
import { strictStreamUrl } from '@stargazing/stream-proxy/stream-url';
import { PLAYBACK_HEADER_SETS, PLAYBACK_HEADERS } from '@stargazing/telescope';
import type { StreamHost } from './stream-host.ts';

/** Serves the stream proxy's path on the page's local origin from `host`. */
export async function routeStreamProxy(context: BrowserContext, host: StreamHost): Promise<void> {
	await context.route(
		(url) => url.hostname === 'localhost' && url.pathname === '/stream',
		async (route) => {
			const request = route.request();
			const parameters = new URL(request.url()).searchParams;
			const target = parameters.get('url');
			const strict = target === null ? undefined : strictStreamUrl(target);
			const name = parameters.get('headers');
			const headerSet = PLAYBACK_HEADER_SETS.find((set) => set === name);
			if (request.method() !== 'GET' || strict?.ok !== true || headerSet === undefined) {
				await route.fulfill({ status: 400 });
				return;
			}
			const headers: Readonly<Record<string, string>> = PLAYBACK_HEADERS[headerSet];
			const answer = host(new URL(strict.value), {
				origin: headers['Origin'],
				referer: headers['Referer'],
				range: (await request.headerValue('range')) ?? undefined
			});
			await route.fulfill({ status: answer.status, headers: answer.headers, body: answer.body });
		}
	);
}
