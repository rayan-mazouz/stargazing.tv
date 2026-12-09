/**
 * Tests of the development routing: only `/stream` on the dev server's origin reaches the
 * stream proxy; everything else goes on to the network.
 * @module
 */

import { describe, expect, it } from 'vitest';
import {
	createDevelopmentRequestHandler,
	isDevelopmentProxyRequest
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
