/**
 * Tests of the development routing: only `/stream` on the dev server's origin reaches the
 * stream proxy; everything else goes on to the network, with the page's `Origin` when it leaves
 * the dev server's origin.
 * @module
 */

import { describe, expect, it } from 'vitest';
import {
	createDevelopmentRequestHandler,
	isDevelopmentProxyRequest,
	withPageOrigin
} from './development-stream-proxy.ts';

const ORIGIN = 'http://localhost:5173';
const STREAM = `${ORIGIN}/stream?url=${encodeURIComponent('https://cdn.example.com/a.m3u8')}`;

describe('isDevelopmentProxyRequest', () => {
	it('takes only the proxy path on the dev server’s origin', () => {
		expect(isDevelopmentProxyRequest(new Request(STREAM), ORIGIN)).toBe(true);
		for (const url of [
			`${ORIGIN}/`,
			`${ORIGIN}/stream/x`,
			`${ORIGIN}/src/lib/player/player-state.svelte.ts`,
			'http://localhost:5174/stream?url=x',
			'http://localhost:8787/stream?url=x',
			'http://127.0.0.1:5173/stream?url=x'
		]) {
			expect(isDevelopmentProxyRequest(new Request(url), ORIGIN), url).toBe(false);
		}
	});
});

describe('createDevelopmentRequestHandler', () => {
	it('routes the proxy’s requests to it, with nosniff, and the rest to the network', async () => {
		const routed: string[] = [];
		const handler = createDevelopmentRequestHandler({
			developmentOrigin: ORIGIN,
			proxy: (request) => {
				routed.push(`proxy ${request.url}`);
				return Promise.resolve(new Response('#EXTM3U'));
			},
			passThrough: (request) => {
				routed.push(`network ${request.url}`);
				return Promise.resolve(new Response('ok'));
			}
		});
		const proxied = await handler(new Request(STREAM));
		await handler(new Request(`${ORIGIN}/@vite/client`));
		expect(routed).toEqual([`proxy ${STREAM}`, `network ${ORIGIN}/@vite/client`]);
		expect(proxied.headers.get('x-content-type-options')).toBe('nosniff');
	});
});

describe('withPageOrigin', () => {
	it('gives a request to another origin the page’s', () => {
		const request = withPageOrigin(
			new Request('http://localhost:8787/v0/rooms', { method: 'POST', body: '{}' }),
			ORIGIN
		);
		expect(request.headers.get('origin')).toBe(ORIGIN);
		expect(request.method).toBe('POST');
	});

	it('leaves the dev server’s own requests, and an origin already set, as they are', () => {
		expect(
			withPageOrigin(new Request(`${ORIGIN}/@vite/client`), ORIGIN).headers.has('origin')
		).toBe(false);
		const set = new Request('https://api.themoviedb.org/3/movie/1', {
			headers: { origin: 'http://localhost:5174' }
		});
		expect(withPageOrigin(set, ORIGIN).headers.get('origin')).toBe('http://localhost:5174');
	});
});
