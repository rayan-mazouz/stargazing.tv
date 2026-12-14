/**
 * Tests of the `app` scheme's handler over a small app folder: files with their content types,
 * the single-page fallback, refusals, the security headers on every response, and the routing
 * of `/stream` to the proxy.
 * @module
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAppProtocolHandler, type AppProtocolHandler } from './app-protocol.ts';
import type { StreamFetch } from './stream-proxy.ts';

const POLICY = "default-src 'none'; frame-ancestors 'none'";
const INDEX = '<!doctype html><title>stargazing.tv</title>';

let folder: string;
let handle: AppProtocolHandler;
const streamRequests: string[] = [];

beforeAll(() => {
	folder = mkdtempSync(join(tmpdir(), 'stargazing-app-'));
	mkdirSync(join(folder, 'app', '_app', 'immutable'), { recursive: true });
	writeFileSync(join(folder, 'app', 'index.html'), INDEX);
	writeFileSync(join(folder, 'app', '_app', 'immutable', 'start.js'), 'export {};');
	writeFileSync(join(folder, 'secret.txt'), 'outside the app');
	const fetchStream: StreamFetch = (url) => {
		streamRequests.push(url.href);
		const response = new Response('#EXTM3U', {
			headers: { 'content-type': 'application/vnd.apple.mpegurl' }
		});
		return Promise.resolve({ kind: 'response', response });
	};
	handle = createAppProtocolHandler({ root: join(folder, 'app'), policy: POLICY, fetchStream });
});

afterAll(() => {
	rmSync(folder, { recursive: true, force: true });
});

/** The handler's answer to `url`. */
function get(url: string, init: RequestInit = {}): Promise<Response> {
	return handle(new Request(url, init));
}

describe('the app scheme', () => {
	it('serves index.html at the root', async () => {
		const response = await get('app://stargazing/');
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
		expect(await response.text()).toBe(INDEX);
	});

	it('serves a file with its content type', async () => {
		const response = await get('app://stargazing/_app/immutable/start.js');
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
		expect(await response.text()).toBe('export {};');
	});

	it("serves index.html for the app's routes", async () => {
		for (const path of ['/title/movie/550', '/together/7KQ2M9XD', '/settings/']) {
			const response = await get(`app://stargazing${path}?tab=1`);
			expect(response.status).toBe(200);
			expect(await response.text()).toBe(INDEX);
		}
	});

	it('answers 404 for a missing asset, never index.html', async () => {
		const response = await get('app://stargazing/_app/immutable/missing.js');
		expect(response.status).toBe(404);
		expect(await response.text()).toBe('');
	});

	it.each([
		'/../secret.txt',
		'/%2e%2e/secret.txt',
		'/_app/..%2f..%2fsecret.txt',
		'/..%5csecret.txt',
		'/%00'
	])('never serves anything outside the app folder (%s)', async (path) => {
		const response = await get(`app://stargazing${path}`);
		expect(response.status).not.toBe(200);
		expect(await response.text()).not.toContain('outside the app');
	});

	it('answers 404 for another host', async () => {
		expect((await get('app://elsewhere/')).status).toBe(404);
	});

	it('answers 405 to a method other than GET and HEAD', async () => {
		expect((await get('app://stargazing/', { method: 'POST', body: 'x' })).status).toBe(405);
	});

	it('answers HEAD without a body', async () => {
		const response = await get('app://stargazing/', { method: 'HEAD' });
		expect(response.status).toBe(200);
		expect(await response.text()).toBe('');
	});

	it('sends the policy and nosniff with every response, errors included', async () => {
		for (const url of ['app://stargazing/', 'app://stargazing/missing.js', 'app://elsewhere/']) {
			const response = await get(url);
			expect(response.headers.get('content-security-policy')).toBe(POLICY);
			expect(response.headers.get('x-content-type-options')).toBe('nosniff');
		}
	});

	it('routes /stream to the stream proxy, with the security headers', async () => {
		const target = 'https://cdn.example.com/master.m3u8';
		const response = await get(
			`app://stargazing/stream?url=${encodeURIComponent(target)}&headers=cinejoy`
		);
		expect(response.status).toBe(200);
		expect(await response.text()).toBe('#EXTM3U');
		expect(response.headers.get('content-security-policy')).toBe(POLICY);
		expect(streamRequests).toEqual([target]);
	});
});
