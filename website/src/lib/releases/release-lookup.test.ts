/**
 * Tests of finding the latest release from an invite code, against a fake `fetch`: a release, no
 * release yet, a wrong code, a code that can't be one, and every failure, with the reads'
 * addresses and options.
 * @module
 */

import * as v from 'valibot';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadOriginSchema } from '#lib/configuration/website-configuration.ts';
import releaseFixture from '../../../tests/fixtures/release.json';
import { findRelease, type Fetch } from './release-lookup.ts';

const origin = v.parse(downloadOriginSchema, 'https://download.stargazing.tv');
const APP_PATH = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
/** The code as people write it; normalized, `STARGAZING2026`. */
const CODE = ' stargazing-2026 ';
/** The pointer of `STARGAZING2026`: `printf STARGAZING2026 | sha256sum`. */
const POINTER_URL =
	'https://download.stargazing.tv/invite/ed14e6455e47b29a3592161154887ebc915bfe7097bc4eef8436ab1e7d1495e1.json';
const MANIFEST_URL = `https://download.stargazing.tv/${APP_PATH}/release.json`;
const POINTER = JSON.stringify({ format: 'stargazing-invite', version: 0, appPath: APP_PATH });

interface Answer {
	readonly status: number;
	readonly body: string;
}

/** A fake `fetch` answering each address (without its query string) from `answers`; 404 otherwise. */
function fakeFetch(answers: Readonly<Record<string, Answer>>): {
	readonly fetch: Fetch;
	readonly requests: { url: string; init: RequestInit }[];
} {
	const requests: { url: string; init: RequestInit }[] = [];
	const fetch: Fetch = (url, init) => {
		requests.push({ url, init });
		const address = new URL(url);
		const answer = answers[`${address.origin}${address.pathname}`] ?? { status: 404, body: '' };
		return Promise.resolve(new Response(answer.body, { status: answer.status }));
	};
	return { fetch, requests };
}

const published = {
	[POINTER_URL]: { status: 200, body: POINTER },
	[MANIFEST_URL]: { status: 200, body: JSON.stringify(releaseFixture) }
};

afterEach(() => {
	vi.useRealTimers();
});

describe('findRelease', () => {
	it('reads the pointer, then the manifest in its app path', async () => {
		const { fetch, requests } = fakeFetch(published);
		expect(await findRelease(origin, CODE, new AbortController().signal, fetch)).toEqual({
			ok: true,
			value: { code: 'STARGAZING2026', appPath: APP_PATH, release: releaseFixture }
		});
		expect(requests.map(({ url }) => url.slice(0, url.indexOf('?')))).toEqual([
			POINTER_URL,
			MANIFEST_URL
		]);
		for (const { init } of requests) {
			expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store' });
		}
	});

	it('reads past the edge cache, with a query string no other read has used', async () => {
		const { fetch, requests } = fakeFetch(published);
		await findRelease(origin, CODE, new AbortController().signal, fetch);
		const [pointer, manifest] = requests.map(({ url }) => new URL(url).searchParams.get('fresh'));
		expect(pointer).toMatch(/^[0-9a-f-]{36}$/);
		expect(manifest).toMatch(/^[0-9a-f-]{36}$/);
		expect(manifest).not.toBe(pointer);
	});

	it('says the code is wrong when it has no pointer, and reads nothing else', async () => {
		const { fetch, requests } = fakeFetch({});
		expect(await findRelease(origin, 'WRONG-CODE-1', new AbortController().signal, fetch)).toEqual({
			ok: false,
			error: 'wrongCode'
		});
		expect(requests).toHaveLength(1);
	});

	it.each(['', 'short', 'été-2026-code', 'A'.repeat(65)])(
		'refuses %j, which no invite code is, and reads nothing',
		async (typed) => {
			const { fetch, requests } = fakeFetch(published);
			expect(await findRelease(origin, typed, new AbortController().signal, fetch)).toEqual({
				ok: false,
				error: 'invalidCode'
			});
			expect(requests).toHaveLength(0);
		}
	);

	it('finds no release when the pointer has no manifest yet', async () => {
		const { fetch } = fakeFetch({ [POINTER_URL]: { status: 200, body: POINTER } });
		expect(await findRelease(origin, CODE, new AbortController().signal, fetch)).toEqual({
			ok: true,
			value: { code: 'STARGAZING2026', appPath: APP_PATH, release: undefined }
		});
	});

	it.each([
		['the pointer', POINTER_URL, { status: 500, body: '{}' }, 'upstream'],
		['the manifest', MANIFEST_URL, { status: 403, body: '{}' }, 'upstream'],
		['the pointer', POINTER_URL, { status: 200, body: 'not json' }, 'invalidResponse'],
		['the pointer', POINTER_URL, { status: 200, body: ' '.repeat(1025) }, 'invalidResponse'],
		[
			'the pointer',
			POINTER_URL,
			{ status: 200, body: JSON.stringify({ format: 'stargazing-invite', version: 0 }) },
			'invalidResponse'
		],
		['the manifest', MANIFEST_URL, { status: 200, body: '{"format":"other"}' }, 'invalidResponse'],
		[
			'the manifest',
			MANIFEST_URL,
			{ status: 200, body: ' '.repeat(256 * 1024 + 1) },
			'invalidResponse'
		]
	])('fails when %s answers %j', async (_file, url, answer, error) => {
		const { fetch } = fakeFetch({ ...published, [url]: answer });
		expect(await findRelease(origin, CODE, new AbortController().signal, fetch)).toEqual({
			ok: false,
			error
		});
	});

	it('fails when the bucket cannot be reached, or redirects', async () => {
		const fetch: Fetch = () => Promise.reject(new TypeError('Failed to fetch'));
		expect(await findRelease(origin, CODE, new AbortController().signal, fetch)).toEqual({
			ok: false,
			error: 'network'
		});
	});

	it('gives up on a read after 15 seconds', async () => {
		vi.useFakeTimers();
		// The digest is computed off the main thread, on real time: the clock moves once the read
		// has started.
		const { promise: started, resolve: start } = Promise.withResolvers<undefined>();
		const fetch: Fetch = (_url, init) =>
			new Promise((_resolve, reject) => {
				start(undefined);
				init.signal?.addEventListener('abort', () => {
					reject(new DOMException('aborted', 'AbortError'));
				});
			});
		const result = findRelease(origin, CODE, new AbortController().signal, fetch);
		await started;
		await vi.advanceTimersByTimeAsync(14_999);
		let settled = false;
		void result.then(() => {
			settled = true;
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(settled).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(await result).toEqual({ ok: false, error: 'timeout' });
	});

	it('stops when its signal aborts', async () => {
		const controller = new AbortController();
		const { promise: started, resolve: start } = Promise.withResolvers<undefined>();
		const fetch: Fetch = (_url, init) =>
			new Promise((_resolve, reject) => {
				start(undefined);
				init.signal?.addEventListener('abort', () => {
					reject(new DOMException('aborted', 'AbortError'));
				});
			});
		const result = findRelease(origin, CODE, controller.signal, fetch);
		await started;
		controller.abort();
		expect(await result).toEqual({ ok: false, error: 'aborted' });
	});

	it('reads nothing once its signal has aborted', async () => {
		const controller = new AbortController();
		controller.abort();
		const { fetch, requests } = fakeFetch(published);
		expect(await findRelease(origin, CODE, controller.signal, fetch)).toEqual({
			ok: false,
			error: 'aborted'
		});
		expect(requests).toHaveLength(0);
	});
});
