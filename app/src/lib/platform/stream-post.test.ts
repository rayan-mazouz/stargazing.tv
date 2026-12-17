/**
 * Tests of the page's side of the stream proxy's one `POST`: what it refuses without asking a
 * shell, how it asks each shell (the proxy's path, or the Android plugin), and the `Response` it
 * builds from the plugin's answer.
 * @module
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AndroidShellPlugin, LoadedShellPlugin } from './android-plugin.ts';
import { fakeShellPlugin } from './fixtures/fake-shell-plugin.ts';
import { postThroughStreamProxy } from './stream-post.ts';

const plugins = vi.hoisted(() => {
	const state: { loaded: LoadedShellPlugin | undefined } = { loaded: undefined };
	return state;
});

vi.mock('./android-plugin.ts', () => ({
	androidShellPlugin: () => Promise.resolve(plugins.loaded)
}));

const STREAM_URL = 'https://api.moviez.ac/api/v2/stream';
const BODY = '{"t":"eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MX0.c2ln_-+/="}';

/** The Android plugin, its `postStream` answering with `postStream`. */
function androidPlugin(postStream: AndroidShellPlugin['postStream']): LoadedShellPlugin {
	return { shell: fakeShellPlugin(() => ({ postStream })).plugin };
}

let fetch: ReturnType<typeof vi.fn<typeof globalThis.fetch>>;

beforeEach(() => {
	fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(new Response('{}')));
	vi.stubGlobal('fetch', fetch);
	plugins.loaded = undefined;
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('postThroughStreamProxy', () => {
	it.each([
		['another URL', 'https://api.moviez.ac/api/v2/streams', 'moviez', BODY],
		['another header set', STREAM_URL, 'cinejoy', BODY],
		['an empty token', STREAM_URL, 'moviez', '{"t":""}'],
		['another field', STREAM_URL, 'moviez', '{"t":"a","u":"b"}'],
		['a token too long', STREAM_URL, 'moviez', `{"t":"${'a'.repeat(2049)}"}`],
		['a body that is not the token', STREAM_URL, 'moviez', 't=a']
	])('answers 400 for %s, asking no shell', async (_case, url, headerSet, body) => {
		const postStream = vi.fn<AndroidShellPlugin['postStream']>();
		plugins.loaded = androidPlugin(postStream);
		const response = await postThroughStreamProxy(
			url,
			headerSet,
			body,
			new AbortController().signal
		);
		expect(response.status).toBe(400);
		expect(fetch).not.toHaveBeenCalled();
		expect(postStream).not.toHaveBeenCalled();
	});

	it("posts to the proxy's path outside the Android app, with the body and its type only", async () => {
		const signal = new AbortController().signal;
		await postThroughStreamProxy(STREAM_URL, 'moviez', BODY, signal);
		expect(fetch.mock.calls).toEqual([
			[
				'/stream?url=https%3A%2F%2Fapi.moviez.ac%2Fapi%2Fv2%2Fstream&headers=moviez',
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: BODY,
					signal,
					credentials: 'omit'
				}
			]
		]);
	});

	it("asks the Android plugin, and answers its host's status, type and body", async () => {
		const postStream = vi.fn<AndroidShellPlugin['postStream']>(() =>
			Promise.resolve({
				status: 200,
				contentType: 'application/json; charset=utf-8',
				body: btoa('{"hls":"x"}')
			})
		);
		plugins.loaded = androidPlugin(postStream);
		const response = await postThroughStreamProxy(
			STREAM_URL,
			'moviez',
			BODY,
			new AbortController().signal
		);
		expect(postStream.mock.calls).toEqual([[{ url: STREAM_URL, headerSet: 'moviez', body: BODY }]]);
		expect(fetch).not.toHaveBeenCalled();
		expect(response.status).toBe(200);
		expect([...response.headers]).toEqual([['content-type', 'application/json; charset=utf-8']]);
		expect(await response.text()).toBe('{"hls":"x"}');
	});

	it("answers the plugin's refusal or failure as it gives it, without a body for 204", async () => {
		plugins.loaded = androidPlugin(() => Promise.resolve({ status: 504, body: '' }));
		const timedOut = await postThroughStreamProxy(
			STREAM_URL,
			'moviez',
			BODY,
			new AbortController().signal
		);
		expect(timedOut.status).toBe(504);
		expect(timedOut.headers.get('content-type')).toBeNull();
		plugins.loaded = androidPlugin(() => Promise.resolve({ status: 204, body: '' }));
		const empty = await postThroughStreamProxy(
			STREAM_URL,
			'moviez',
			BODY,
			new AbortController().signal
		);
		expect(empty.status).toBe(204);
		expect(empty.body).toBeNull();
	});

	it.each([
		['no answer', undefined],
		['a status out of range', { status: 302, body: '' }],
		['a body that is not base64', { status: 200, body: '{}' }],
		['a body over the cap', { status: 200, body: 'A'.repeat(87_388) }],
		['an invalid Content-Type', { status: 200, contentType: 'text/html\r\nx: y', body: '' }]
	])('answers 502 for %s from the plugin', async (_case, answer) => {
		plugins.loaded = androidPlugin(() => Promise.resolve(answer));
		const response = await postThroughStreamProxy(
			STREAM_URL,
			'moviez',
			BODY,
			new AbortController().signal
		);
		expect(response.status).toBe(502);
	});

	it('answers 502 when the plugin rejects', async () => {
		plugins.loaded = androidPlugin(() => Promise.reject(new Error('bridge down')));
		const response = await postThroughStreamProxy(
			STREAM_URL,
			'moviez',
			BODY,
			new AbortController().signal
		);
		expect(response.status).toBe(502);
	});

	it('rejects as fetch does once its signal aborts, whatever the plugin still does', async () => {
		const postStream = vi.fn<AndroidShellPlugin['postStream']>(() => new Promise(() => undefined));
		plugins.loaded = androidPlugin(postStream);
		const controller = new AbortController();
		const pending = postThroughStreamProxy(STREAM_URL, 'moviez', BODY, controller.signal);
		await vi.waitFor(() => {
			expect(postStream).toHaveBeenCalledOnce();
		});
		controller.abort();
		await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
	});
});
