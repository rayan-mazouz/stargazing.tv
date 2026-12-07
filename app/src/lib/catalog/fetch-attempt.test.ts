/**
 * Tests of one attempt at a request: what each kind of response and failure becomes, the time
 * limit (on fake timers) and the caller's signal.
 * @module
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorForStatus, fetchAttempt, REQUEST_TIMEOUT_MS } from './fetch-attempt.ts';
import { fakeFetch, jsonResponse } from './fixtures/fake-fetch.ts';

const url = new URL('https://api.themoviedb.org/3/movie/129');

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('errorForStatus', () => {
	it.each([
		[404, { kind: 'notFound' }],
		[429, { kind: 'rateLimited' }],
		[401, { kind: 'upstream', status: 401 }],
		[503, { kind: 'upstream', status: 503 }]
	])('%i is %j', (status, error) => {
		expect(errorForStatus(status)).toEqual(error);
	});
});

describe('fetchAttempt', () => {
	it('returns the JSON body of a success, fetched without credentials or referrer', async () => {
		let init: RequestInit | undefined;
		const fetchFunction: typeof fetch = (_input, requestInit) => {
			init = requestInit;
			return Promise.resolve(jsonResponse({ id: 129 }));
		};
		const result = await fetchAttempt(url, fetchFunction, new AbortController().signal);
		expect(result).toEqual({ ok: true, value: { id: 129 } });
		expect(init?.credentials).toBe('omit');
		expect(init?.referrerPolicy).toBe('no-referrer');
	});

	it('returns the status error with its Retry-After header', async () => {
		const { fetch } = fakeFetch(() => jsonResponse({}, 429, { 'Retry-After': '2' }));
		expect(await fetchAttempt(url, fetch, new AbortController().signal)).toEqual({
			ok: false,
			error: { error: { kind: 'rateLimited' }, retryAfter: '2' }
		});
	});

	it('returns invalidResponse for a body that is not JSON', async () => {
		const { fetch } = fakeFetch(() => new Response('<html>', { status: 200 }));
		expect(await fetchAttempt(url, fetch, new AbortController().signal)).toEqual({
			ok: false,
			error: { error: { kind: 'invalidResponse' } }
		});
	});

	it('returns network when fetch fails', async () => {
		const { fetch } = fakeFetch(() => Promise.reject(new TypeError('Failed to fetch')));
		expect(await fetchAttempt(url, fetch, new AbortController().signal)).toEqual({
			ok: false,
			error: { error: { kind: 'network' } }
		});
	});

	it('returns timeout when no response comes within the limit', async () => {
		const { fetch } = fakeFetch(() => new Promise<Response>(() => undefined));
		const attempt = fetchAttempt(url, fetch, new AbortController().signal);
		await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
		let settled = false;
		void attempt.then(() => (settled = true));
		await vi.advanceTimersByTimeAsync(0);
		expect(settled).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(await attempt).toEqual({ ok: false, error: { error: { kind: 'timeout' } } });
	});

	it('stops when the signal aborts, and clears its timer', async () => {
		const { fetch } = fakeFetch(() => new Promise<Response>(() => undefined));
		const controller = new AbortController();
		const attempt = fetchAttempt(url, fetch, controller.signal);
		controller.abort();
		expect(await attempt).toEqual({ ok: false, error: { error: { kind: 'network' } } });
		expect(vi.getTimerCount()).toBe(0);
	});
});
