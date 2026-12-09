/**
 * Tests of the page's side of the stream proxy: the URL it asks (written strictly, or refused),
 * and the headers it sends.
 * @module
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchThroughStreamProxy, streamProxyUrl } from './stream-proxy.ts';

describe('streamProxyUrl', () => {
	it('names the file in the query, written strictly, then encoded', () => {
		expect(streamProxyUrl('https://cdn.example.com/a b/seg-1.png?token=x&y=1')).toEqual({
			ok: true,
			value: '/stream?url=https%3A%2F%2Fcdn.example.com%2Fa%2520b%2Fseg-1.png%3Ftoken%3Dx%26y%3D1'
		});
		expect(streamProxyUrl('https://cdn.example.com/a|b\\c.ts#t=1')).toEqual({
			ok: true,
			value: '/stream?url=https%3A%2F%2Fcdn.example.com%2Fa%257Cb%2Fc.ts'
		});
	});

	it('fails for a URL the proxy refuses', () => {
		expect(streamProxyUrl('https://127.0.0.1/a.m3u8')).toEqual({ ok: false, error: 'notAllowed' });
		expect(streamProxyUrl('not a url')).toEqual({ ok: false, error: 'notAllowed' });
	});
});

describe('fetchThroughStreamProxy', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('sends only the range, without credentials, with the caller’s signal, and never a refused URL', async () => {
		const fetch = vi.fn(() => Promise.resolve(new Response('ok')));
		vi.stubGlobal('fetch', fetch);
		const signal = new AbortController().signal;
		await fetchThroughStreamProxy('https://cdn.example.com/seg.ts', {
			headers: {
				Origin: 'https://cinejoy.pk',
				Referer: 'https://cinejoy.pk/',
				Range: 'bytes=0-1023'
			},
			signal
		});
		await fetchThroughStreamProxy('https://cdn.example.com/a.m3u8', {
			headers: { Origin: 'https://cinejoy.pk' },
			signal
		});
		const refused = await fetchThroughStreamProxy('https://192.168.1.1/seg.ts', {
			headers: {},
			signal
		});
		expect(refused.status).toBe(400);
		expect(fetch.mock.calls).toEqual([
			[
				'/stream?url=https%3A%2F%2Fcdn.example.com%2Fseg.ts',
				{ headers: { Range: 'bytes=0-1023' }, signal, credentials: 'omit' }
			],
			[
				'/stream?url=https%3A%2F%2Fcdn.example.com%2Fa.m3u8',
				{ headers: {}, signal, credentials: 'omit' }
			]
		]);
	});
});
