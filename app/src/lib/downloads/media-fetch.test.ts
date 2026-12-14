/**
 * Tests of fetching a download's files: byte ranges, retries after transient failures only, the
 * size cap, and the idle timeout, with fake timers and a fake stream host.
 * @module
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchMediaFile, MAXIMUM_MEDIA_FILE_BYTES, MEDIA_IDLE_TIMEOUT_MS } from './media-fetch.ts';
import type { PlaybackHeaderSet } from '#lib/platform/stream-proxy.ts';

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

/** A fake stream host answering each request with the next of `responses`, recording requests. */
function host(...responses: (() => Response)[]): {
	fetch: (
		url: string,
		init: {
			headers: Readonly<Record<string, string>>;
			headerSet: PlaybackHeaderSet;
			signal: AbortSignal;
		}
	) => Promise<Response>;
	requests: { url: string; headers: Readonly<Record<string, string>>; headerSet: string }[];
} {
	const requests: {
		url: string;
		headers: Readonly<Record<string, string>>;
		headerSet: string;
	}[] = [];
	return {
		requests,
		fetch: (url, init) => {
			requests.push({ url, headers: init.headers, headerSet: init.headerSet });
			const next = responses.shift();
			return next === undefined
				? Promise.reject(new TypeError('offline'))
				: Promise.resolve(next());
		}
	};
}

const FILE = {
	url: 'https://cdn.example.com/segment-1.ts',
	headerSet: 'cinejoy',
	byteRange: undefined
} as const;

describe('fetchMediaFile', () => {
	it('reads a whole file', async () => {
		const { fetch, requests } = host(() => new Response(Uint8Array.of(1, 2, 3)));
		expect(await fetchMediaFile(FILE, fetch, new AbortController().signal)).toEqual({
			ok: true,
			value: Uint8Array.of(1, 2, 3)
		});
		expect(requests).toEqual([{ url: FILE.url, headers: {}, headerSet: 'cinejoy' }]);
	});

	it('asks for a byte range, and takes only that range back', async () => {
		const ranged = { ...FILE, byteRange: { offset: 100, length: 3 } };
		const { fetch, requests } = host(() => new Response(Uint8Array.of(7, 8, 9), { status: 206 }));
		expect(await fetchMediaFile(ranged, fetch, new AbortController().signal)).toEqual({
			ok: true,
			value: Uint8Array.of(7, 8, 9)
		});
		expect(requests[0]?.headers).toEqual({ Range: 'bytes=100-102' });
		// A host that ignores the range answers the whole file, which isn't the segment.
		const ignoring = host(() => new Response(Uint8Array.of(1, 2, 3, 4)));
		expect(await fetchMediaFile(ranged, ignoring.fetch, new AbortController().signal)).toEqual({
			ok: false,
			error: 'upstream'
		});
	});

	it('tries again after a network failure or a 503, twice at most', async () => {
		const { fetch, requests } = host(
			() => new Response(null, { status: 503 }),
			() => {
				throw new TypeError('offline');
			},
			() => new Response(Uint8Array.of(5))
		);
		const fetching = fetchMediaFile(FILE, fetch, new AbortController().signal);
		await vi.advanceTimersByTimeAsync(2_000);
		await vi.advanceTimersByTimeAsync(6_000);
		expect(await fetching).toEqual({ ok: true, value: Uint8Array.of(5) });
		expect(requests).toHaveLength(3);
		const failing = host();
		const failed = fetchMediaFile(FILE, failing.fetch, new AbortController().signal);
		await vi.advanceTimersByTimeAsync(8_000);
		expect(await failed).toEqual({ ok: false, error: 'network' });
		expect(failing.requests).toHaveLength(3);
	});

	it('does not try again after a refusal', async () => {
		const { fetch, requests } = host(() => new Response(null, { status: 403 }));
		expect(await fetchMediaFile(FILE, fetch, new AbortController().signal)).toEqual({
			ok: false,
			error: 'upstream'
		});
		expect(requests).toHaveLength(1);
	});

	it('refuses a file over the cap', async () => {
		const { fetch } = host(
			() =>
				new Response(Uint8Array.of(1), {
					headers: { 'content-length': String(MAXIMUM_MEDIA_FILE_BYTES + 1) }
				})
		);
		expect(await fetchMediaFile(FILE, fetch, new AbortController().signal)).toEqual({
			ok: false,
			error: 'tooLarge'
		});
	});

	it('gives up on a file that stops sending, and stops when aborted', async () => {
		const stalled = (_url: string, init: { signal: AbortSignal }): Promise<Response> =>
			new Promise((_resolve, reject) => {
				init.signal.addEventListener('abort', () => {
					reject(new DOMException('aborted', 'AbortError'));
				});
			});
		const fetching = fetchMediaFile(FILE, stalled, new AbortController().signal);
		await vi.advanceTimersByTimeAsync(3 * MEDIA_IDLE_TIMEOUT_MS + 8_000);
		expect(await fetching).toEqual({ ok: false, error: 'timeout' });
		const controller = new AbortController();
		const aborted = fetchMediaFile(FILE, stalled, controller.signal);
		controller.abort();
		expect(await aborted).toEqual({ ok: false, error: 'aborted' });
	});
});
