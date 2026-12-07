/**
 * Tests of an endpoint: validation, the cache and its time to live, sharing of identical
 * requests in flight, the retry and its timing (on fake timers), and the caller's signal.
 * @module
 */

import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemClock } from '#lib/clock.ts';
import { tmdbApiKeySchema } from '#lib/configuration/public-configuration.ts';
import { fakeFetch, jsonResponse, type FakeHandler } from './fixtures/fake-fetch.ts';
import { TmdbEndpoint } from './tmdb-endpoint.ts';

const connection = {
	apiKey: v.parse(tmdbApiKeySchema, '0123456789abcdef0123456789abcdef'),
	clock: systemClock
};
const schema = v.object({ id: v.number() });
const request = { path: '/movie/129' };

function setUp(handler: FakeHandler): {
	endpoint: TmdbEndpoint<v.InferOutput<typeof schema>>;
	fetch: typeof fetch;
	urls: URL[];
} {
	const endpoint = new TmdbEndpoint(connection, schema, {
		maximumEntries: 10,
		timeToLiveMs: 60_000
	});
	return { endpoint, ...fakeFetch(handler) };
}

/** Responds with each of `responses` in turn, then with the last one. */
function sequence(...responses: (() => Response)[]): FakeHandler {
	let index = 0;
	return () => {
		const respond = responses[Math.min(index, responses.length - 1)] ?? (() => jsonResponse({}));
		index += 1;
		return respond();
	};
}

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 7, 12) });
});

afterEach(() => {
	vi.useRealTimers();
});

describe('TmdbEndpoint', () => {
	it('returns the validated response, from the cache until it expires', async () => {
		const { endpoint, fetch, urls } = setUp(() => jsonResponse({ id: 129, extra: true }));
		const signal = new AbortController().signal;
		expect(await endpoint.get(request, { fetch, signal })).toEqual({
			ok: true,
			value: { id: 129 }
		});
		expect(await endpoint.get(request, { fetch, signal })).toEqual({
			ok: true,
			value: { id: 129 }
		});
		expect(urls).toHaveLength(1);
		expect(urls[0]?.href).toBe(
			'https://api.themoviedb.org/3/movie/129?api_key=0123456789abcdef0123456789abcdef&language=en-US'
		);
		vi.setSystemTime(Date.UTC(2026, 11, 7, 12, 1));
		await endpoint.get(request, { fetch, signal });
		expect(urls).toHaveLength(2);
	});

	it('shares one request between callers asking at the same time', async () => {
		const { endpoint, fetch, urls } = setUp(() => jsonResponse({ id: 129 }));
		const results = await Promise.all([
			endpoint.get(request, { fetch, signal: new AbortController().signal }),
			endpoint.get(request, { fetch, signal: new AbortController().signal })
		]);
		expect(results).toEqual([
			{ ok: true, value: { id: 129 } },
			{ ok: true, value: { id: 129 } }
		]);
		expect(urls).toHaveLength(1);
	});

	it('returns invalidResponse for a body the schema refuses, and does not cache it', async () => {
		const { endpoint, fetch, urls } = setUp(() => jsonResponse({ id: 'not a number' }));
		const signal = new AbortController().signal;
		expect(await endpoint.get(request, { fetch, signal })).toEqual({
			ok: false,
			error: { kind: 'invalidResponse' }
		});
		await endpoint.get(request, { fetch, signal });
		expect(urls).toHaveLength(2);
	});

	it('retries a 503 once, after one second', async () => {
		const { endpoint, fetch, urls } = setUp(
			sequence(
				() => jsonResponse({}, 503),
				() => jsonResponse({ id: 129 })
			)
		);
		const result = endpoint.get(request, { fetch, signal: new AbortController().signal });
		await vi.advanceTimersByTimeAsync(999);
		expect(urls).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(urls).toHaveLength(2);
		expect(await result).toEqual({ ok: true, value: { id: 129 } });
	});

	it('honours Retry-After on a 429, and gives up after the second failure', async () => {
		const { endpoint, fetch, urls } = setUp(() => jsonResponse({}, 429, { 'Retry-After': '3' }));
		const result = endpoint.get(request, { fetch, signal: new AbortController().signal });
		await vi.advanceTimersByTimeAsync(2999);
		expect(urls).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(await result).toEqual({ ok: false, error: { kind: 'rateLimited' } });
		expect(urls).toHaveLength(2);
	});

	it('does not retry a 404', async () => {
		const { endpoint, fetch, urls } = setUp(() => jsonResponse({}, 404));
		expect(await endpoint.get(request, { fetch, signal: new AbortController().signal })).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});
		expect(urls).toHaveLength(1);
	});

	it('returns aborted, and stops waiting to retry', async () => {
		const { endpoint, fetch, urls } = setUp(() => jsonResponse({}, 502));
		const controller = new AbortController();
		const result = endpoint.get(request, { fetch, signal: controller.signal });
		await vi.advanceTimersByTimeAsync(0);
		controller.abort();
		expect(await result).toEqual({ ok: false, error: { kind: 'aborted' } });
		await vi.advanceTimersByTimeAsync(5_000);
		expect(urls).toHaveLength(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('returns aborted at once when the signal has already aborted', async () => {
		const { endpoint, fetch, urls } = setUp(() => jsonResponse({ id: 129 }));
		const controller = new AbortController();
		controller.abort();
		expect(await endpoint.get(request, { fetch, signal: controller.signal })).toEqual({
			ok: false,
			error: { kind: 'aborted' }
		});
		expect(urls).toHaveLength(0);
	});
});
