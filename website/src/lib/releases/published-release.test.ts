/**
 * Tests of reading the latest release from the download bucket, against a fake `fetch`: no
 * release yet, the release's manifest, and every failure that must stop the build.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { downloadOriginSchema } from '#lib/configuration/website-configuration.ts';
import releaseFixture from '../../../tests/fixtures/release.json';
import { latestPublishedRelease, type Fetch } from './published-release.ts';

const origin = v.parse(downloadOriginSchema, 'https://download.stargazing.tv');
const MANIFEST_URL = 'https://download.stargazing.tv/release.json';

/** The manifest's address with a query string: each read adds its own. */
function isManifestUrl(url: string): boolean {
	return url.startsWith(`${MANIFEST_URL}?`);
}

/** A fake `fetch` answering the manifest's address with `status` and `body`. */
function fakeFetch(
	status: number,
	body: string
): { readonly fetch: Fetch; readonly requests: { url: string; init: RequestInit }[] } {
	const requests: { url: string; init: RequestInit }[] = [];
	const fetch: Fetch = (url, init) => {
		requests.push({ url, init });
		if (!isManifestUrl(url)) return Promise.reject(new TypeError('fetch failed'));
		return Promise.resolve(new Response(body, { status }));
	};
	return { fetch, requests };
}

describe('latestPublishedRelease', () => {
	it("reads the bucket's manifest, refusing redirects", async () => {
		const { fetch, requests } = fakeFetch(200, JSON.stringify(releaseFixture));
		expect(await latestPublishedRelease(origin, fetch)).toEqual({
			ok: true,
			value: releaseFixture
		});
		expect(requests).toHaveLength(1);
		expect(requests[0]?.init.redirect).toBe('error');
	});

	it('reads past the edge cache, with a query string no other read has used', async () => {
		const { fetch, requests } = fakeFetch(200, JSON.stringify(releaseFixture));
		await latestPublishedRelease(origin, fetch);
		await latestPublishedRelease(origin, fetch);
		const [first, second] = requests.map(({ url }) => new URL(url));
		expect(`${first?.origin ?? ''}${first?.pathname ?? ''}`).toBe(MANIFEST_URL);
		expect(first?.searchParams.get('build')).toMatch(/^[0-9a-f-]{36}$/);
		expect(second?.searchParams.get('build')).not.toBe(first?.searchParams.get('build'));
	});

	it('says there is no release when the bucket has no manifest', async () => {
		const { fetch } = fakeFetch(404, '<Error><Code>NoSuchKey</Code></Error>');
		expect(await latestPublishedRelease(origin, fetch)).toEqual({ ok: true, value: undefined });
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
		expect((await latestPublishedRelease(origin, fetch)).ok).toBe(false);
	});

	it('fails when the bucket cannot be reached', async () => {
		const fetch: Fetch = () => Promise.reject(new TypeError('fetch failed'));
		expect(await latestPublishedRelease(origin, fetch)).toEqual({
			ok: false,
			error: `${MANIFEST_URL}: fetch failed`
		});
	});
});
