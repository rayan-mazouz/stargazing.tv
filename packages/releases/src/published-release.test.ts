/**
 * Tests of reading the latest release from the download bucket, against a fake `fetch`: no
 * release yet, the release's manifest, and every failure that must stop the build.
 * @module
 */

import { describe, expect, it } from 'vitest';
import releaseFixture from './fixtures/release.json' with { type: 'json' };
import { latestPublishedRelease, type Fetch } from './published-release.ts';

const base = 'https://download.stargazing.tv/0123456789abcdef0123456789abcdef';
const MANIFEST_URL = 'https://download.stargazing.tv/0123456789abcdef0123456789abcdef/release.json';

/** The manifest's address without its query string, which differs every time. */
function withoutQuery(url: string): string {
	return url.split('?')[0] ?? url;
}

/** A fake `fetch` answering the manifest's address with `status` and `body`. */
function fakeFetch(
	status: number,
	body: string
): { readonly fetch: Fetch; readonly requests: { url: string; init: RequestInit }[] } {
	const requests: { url: string; init: RequestInit }[] = [];
	const fetch: Fetch = (url, init) => {
		requests.push({ url, init });
		if (withoutQuery(url) !== MANIFEST_URL) return Promise.reject(new TypeError('fetch failed'));
		return Promise.resolve(new Response(body, { status }));
	};
	return { fetch, requests };
}

describe('latestPublishedRelease', () => {
	it("reads the bucket's manifest, refusing redirects", async () => {
		const { fetch, requests } = fakeFetch(200, JSON.stringify(releaseFixture));
		expect(await latestPublishedRelease(base, fetch)).toEqual({
			ok: true,
			value: releaseFixture
		});
		expect(requests).toHaveLength(1);
		expect(requests[0]?.init.redirect).toBe('error');
	});

	it('asks with a query string of its own each time, so it never reads a cached copy', async () => {
		const { fetch, requests } = fakeFetch(200, JSON.stringify(releaseFixture));
		await latestPublishedRelease(base, fetch);
		await latestPublishedRelease(base, fetch);
		const queries = requests.map((request) => new URL(request.url).searchParams.get('fresh'));
		expect(queries[0]).toMatch(/^[0-9a-f-]{36}$/);
		expect(queries[1]).not.toBe(queries[0]);
	});

	it('says there is no release when the bucket has no manifest', async () => {
		const { fetch } = fakeFetch(404, '<Error><Code>NoSuchKey</Code></Error>');
		expect(await latestPublishedRelease(base, fetch)).toEqual({ ok: true, value: undefined });
	});

	it.each([
		['a server error', 500, '{}'],
		['a refusal', 403, '{}'],
		['a redirect', 302, ''],
		['a body that is not JSON', 200, '<html></html>'],
		['a body too large', 200, ' '.repeat(256 * 1024 + 1)],
		['an invalid manifest', 200, JSON.stringify({ format: 'other' })],
		['a manifest of another version', 200, JSON.stringify({ ...releaseFixture, version: 1 })]
	])('fails on %s', async (_case, status, body) => {
		const { fetch } = fakeFetch(status, body);
		expect((await latestPublishedRelease(base, fetch)).ok).toBe(false);
	});

	it('fails when the bucket cannot be reached', async () => {
		const fetch: Fetch = () => Promise.reject(new TypeError('fetch failed'));
		expect(await latestPublishedRelease(base, fetch)).toEqual({
			ok: false,
			error: `${MANIFEST_URL}: fetch failed`
		});
	});
});
