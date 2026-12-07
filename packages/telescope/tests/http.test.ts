/**
 * Tests of the HTTP helpers: bounded body reads, and `getJson`'s failures (network, abort,
 * timeout, a reply that isn't JSON), named without the query.
 * @module
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { API_TIMEOUT_MS, getJson, readBody, readUpTo } from '../src/http.ts';
import { untilAborted } from './helpers.ts';

afterEach(() => {
	vi.useRealTimers();
});

/** A response whose body comes in the given chunks, and which records whether it was cancelled. */
function chunkedResponse(chunks: readonly (readonly number[])[]): {
	response: Response;
	cancelled: () => boolean;
} {
	let cancelled = false;
	let index = 0;
	const body = new ReadableStream<Uint8Array>({
		pull(controller) {
			const chunk = chunks[index++];
			if (chunk === undefined) controller.close();
			else controller.enqueue(new Uint8Array(chunk));
		},
		cancel() {
			cancelled = true;
		}
	});
	return { response: new Response(body), cancelled: () => cancelled };
}

describe('readUpTo', () => {
	it('reads only the first bytes, across chunks, then cancels the rest', async () => {
		const { response, cancelled } = chunkedResponse([[1, 2], [3, 4, 5], [6]]);
		expect([...(await readUpTo(response, 4))]).toStrictEqual([1, 2, 3, 4]);
		expect(cancelled()).toBe(true);
	});

	it('returns a shorter body whole', async () => {
		const { response, cancelled } = chunkedResponse([[1, 2]]);
		expect([...(await readUpTo(response, 4))]).toStrictEqual([1, 2]);
		expect(cancelled()).toBe(false);
	});
});

describe('readBody', () => {
	it('refuses a body over the limit', async () => {
		expect(await readBody(chunkedResponse([[1, 2], [3]]).response, 2)).toStrictEqual({
			ok: false,
			message: 'body is larger than 2 bytes'
		});
		const body = await readBody(chunkedResponse([[1, 2]]).response, 2);
		expect(body.ok && [...body.value]).toStrictEqual([1, 2]);
	});
});

describe('getJson', () => {
	it('parses JSON', async () => {
		vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ a: 1 })));
		expect(await getJson('https://host/path?secret=1', undefined)).toStrictEqual({
			ok: true,
			value: { a: 1 }
		});
	});

	it('names failures by host and path, never by query', async () => {
		vi.stubGlobal('fetch', () => Promise.resolve(new Response('<html>')));
		expect(await getJson('https://host/path?secret=1', undefined)).toStrictEqual({
			ok: false,
			error: { kind: 'invalidResponse', message: 'host/path: reply is not JSON' }
		});
	});

	it('tells network errors, aborts and timeouts apart', async () => {
		vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')));
		expect(await getJson('https://host/path', undefined)).toStrictEqual({
			ok: false,
			error: { kind: 'network', message: 'host/path: fetch failed' }
		});

		vi.stubGlobal('fetch', (_url: string, init: { signal: AbortSignal }) => {
			init.signal.throwIfAborted();
			return Promise.resolve(Response.json({}));
		});
		const aborted = await getJson('https://host/path', AbortSignal.abort());
		expect(!aborted.ok && aborted.error.kind).toBe('aborted');

		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		vi.stubGlobal('fetch', (_url: string, init: { signal: AbortSignal }) =>
			untilAborted<Response>(init.signal)
		);
		const pending = getJson('https://host/path', undefined);
		vi.advanceTimersByTime(API_TIMEOUT_MS);
		const timedOut = await pending;
		expect(!timedOut.ok && timedOut.error.kind).toBe('timeout');
	});
});
