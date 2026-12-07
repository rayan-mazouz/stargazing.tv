/**
 * A fake `fetch` for the catalog's tests: it answers each request with what a handler returns,
 * records every URL asked for, and rejects with an `AbortError` when the request's signal aborts,
 * as the real one does. {@link tmdbFixtureFetch} serves recorded fixtures by their request.
 * @module
 */

import { requestKey } from '../tmdb-request.ts';
import type { RecordedFixture } from './recorded-fixtures.ts';

/** A fake `fetch` and the URLs it was called with, in order. */
export interface FakeFetch {
	readonly fetch: typeof fetch;
	readonly urls: URL[];
}

/** Answers a request: a response, or a promise of one (left pending to simulate a slow server). */
export type FakeHandler = (url: URL) => Response | Promise<Response>;

/** A JSON response with `status`, and `headers` if given. */
export function jsonResponse(
	body: unknown,
	status = 200,
	headers: Readonly<Record<string, string>> = {}
): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', ...headers }
	});
}

/** A fake `fetch` answering with `handler`. */
export function fakeFetch(handler: FakeHandler): FakeFetch {
	const urls: URL[] = [];
	const fetchFunction: typeof fetch = (input, init) => {
		const url = new URL(input instanceof Request ? input.url : input);
		urls.push(url);
		const signal = init?.signal ?? undefined;
		return new Promise<Response>((resolve, reject) => {
			const abort = (): void => {
				reject(new DOMException('The operation was aborted.', 'AbortError'));
			};
			if (signal?.aborted === true) {
				abort();
				return;
			}
			signal?.addEventListener('abort', abort, { once: true });
			Promise.resolve(handler(url)).then(resolve, (error: unknown) => {
				reject(error instanceof Error ? error : new Error('The fake handler failed.'));
			});
		});
	};
	return { fetch: fetchFunction, urls };
}

/** The request key of a URL to TMDB's API, as {@link requestKey} computes it for its request. */
export function urlKey(url: URL): string {
	const parameters: Record<string, string> = {};
	for (const [name, value] of url.searchParams) {
		if (name !== 'api_key' && name !== 'language') parameters[name] = value;
	}
	return requestKey({ path: url.pathname.replace(/^\/3/, ''), parameters });
}

/** A fake `fetch` serving `fixtures` by their request, and a `404` for anything else. */
export function tmdbFixtureFetch(fixtures: readonly RecordedFixture[]): FakeFetch {
	const bodies = new Map(fixtures.map((fixture) => [requestKey(fixture.request), fixture.body]));
	return fakeFetch((url) => {
		const key = urlKey(url);
		return bodies.has(key)
			? jsonResponse(bodies.get(key))
			: jsonResponse({ status_code: 34, status_message: 'Not found.' }, 404);
	});
}
