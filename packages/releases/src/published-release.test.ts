/**
 * Tests of reading what the download bucket publishes, against a fake `fetch`: no release yet,
 * the release's manifest, the versions the feeds name and the highest the manifest or a feed names, and every failure
 * that must stop a release, whose message never holds the app path.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { androidFeed as androidFeedOf, androidFeedText } from './android-feed.ts';
import {
	DESKTOP_FEED_FILE_NAMES,
	desktopFeeds,
	desktopFeedText,
	type DesktopFeedFileName,
	type DesktopPackage
} from './desktop-feeds.ts';
import releaseFixture from './fixtures/release.json' with { type: 'json' };
import { latestPublishedRelease, publishedVersions, type Fetch } from './published-release.ts';
import { parseVersion } from './version.ts';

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
			error: 'release.json: fetch failed'
		});
	});

	it('never names the app path in an error', async () => {
		const fetch: Fetch = (url) => Promise.reject(new TypeError(`could not reach ${url}`));
		const result = await latestPublishedRelease(base, fetch);
		expect(result.ok).toBe(false);
		expect(JSON.stringify(result)).not.toContain('0123456789abcdef0123456789abcdef');
	});
});

/** A fake bucket holding `files` (name to body); every other file is missing. */
function fakeBucket(files: Readonly<Record<string, string>>): Fetch {
	return (url) => {
		const name = withoutQuery(url).slice(base.length + 1);
		const body = files[name];
		return Promise.resolve(
			body === undefined ? new Response('', { status: 404 }) : new Response(body, { status: 200 })
		);
	};
}

/** A package of release `version`, as the feeds list it. */
function measuredPackage(version: string, name: string): DesktopPackage {
	return { file: `stargazing-${version}-${name}`, size: 1000, sha512: 'c2hhNTEy' };
}

/** The text of the desktop feed `name` of release `version`, as the release recipe writes it. */
function desktopFeed(version: string, name: DesktopFeedFileName = 'latest.yml'): string {
	const parsed = parseVersion(version);
	if (parsed === undefined) throw new Error(`not a version: ${version}`);
	const feeds = desktopFeeds(parsed, '2026-12-09T10:00:00.000Z', {
		windowsInstaller: measuredPackage(version, 'windows-setup.exe'),
		macosZip: {
			x64: measuredPackage(version, 'macos-x64.zip'),
			arm64: measuredPackage(version, 'macos-arm64.zip')
		},
		linux: {
			x64: {
				deb: measuredPackage(version, 'linux-amd64.deb'),
				rpm: measuredPackage(version, 'linux-x86_64.rpm'),
				appImage: { file: 'stargazing-linux-x86_64.AppImage', size: 1000, sha512: 'c2hhNTEy' }
			},
			arm64: {
				deb: measuredPackage(version, 'linux-arm64.deb'),
				rpm: measuredPackage(version, 'linux-aarch64.rpm'),
				appImage: { file: 'stargazing-linux-arm64.AppImage', size: 1000, sha512: 'c2hhNTEy' }
			}
		}
	});
	return desktopFeedText(feeds[name]);
}

/** The text of the Android feed of release `version`, as the release recipe writes it. */
function androidFeed(version: string): string {
	const parsed = parseVersion(version);
	if (parsed === undefined) throw new Error(`not a version: ${version}`);
	return androidFeedText(
		androidFeedOf(base, parsed, {
			file: `stargazing-${version}.apk`,
			size: 1000,
			sha256: 'a'.repeat(64)
		})
	);
}

describe('publishedVersions', () => {
	it('finds nothing in an empty bucket', async () => {
		expect(await publishedVersions(base, fakeBucket({}))).toEqual({
			ok: true,
			value: { manifest: undefined, feeds: [], highest: undefined }
		});
	});

	it("gives the manifest's version when every feed names the same, as after a release", async () => {
		const bucket = fakeBucket({
			'release.json': JSON.stringify(releaseFixture),
			...Object.fromEntries(
				DESKTOP_FEED_FILE_NAMES.map((name) => [name, desktopFeed('1.4.0', name)])
			),
			'android.json': androidFeed('1.4.0')
		});
		expect(await publishedVersions(base, bucket)).toEqual({
			ok: true,
			value: { manifest: releaseFixture, feeds: ['1.4.0'], highest: '1.4.0' }
		});
	});

	it('gives a higher version a feed names, after a release that stopped before its manifest', async () => {
		const bucket = fakeBucket({
			'release.json': JSON.stringify(releaseFixture),
			'latest-mac.yml': desktopFeed('1.4.1', 'latest-mac.yml'),
			'android.json': androidFeed('1.4.0')
		});
		const result = await publishedVersions(base, bucket);
		expect(result.ok && result.value.highest).toBe('1.4.1');
		expect(result.ok && result.value.feeds).toEqual(['1.4.0', '1.4.1']);
	});

	it('counts the Android feed', async () => {
		const result = await publishedVersions(
			base,
			fakeBucket({ 'android.json': androidFeed('0.2.0') })
		);
		expect(result).toEqual({
			ok: true,
			value: { manifest: undefined, feeds: ['0.2.0'], highest: '0.2.0' }
		});
	});

	it('compares versions as numbers', async () => {
		const bucket = fakeBucket({
			'latest.yml': desktopFeed('1.10.0'),
			'latest-linux.yml': desktopFeed('1.9.0', 'latest-linux.yml')
		});
		const result = await publishedVersions(base, bucket);
		expect(result.ok && result.value.highest).toBe('1.10.0');
		expect(result.ok && result.value.feeds).toEqual(['1.9.0', '1.10.0']);
	});

	it.each([
		['a feed naming no version', { 'latest.yml': JSON.stringify({ files: [] }) }],
		['a feed that is not JSON', { 'latest-linux-arm64.yml': 'version: 1.0.0' }],
		['an invalid version', { 'latest.yml': JSON.stringify({ version: '1.0', files: [] }) }],
		[
			'an Android feed of another format version',
			{ 'android.json': androidFeed('1.0.0').replace('"version": 0', '"version": 1') }
		],
		[
			'an Android feed whose APK is elsewhere',
			{ 'android.json': androidFeed('1.0.0').replace(base, 'https://example.com') }
		]
	])('fails on %s', async (_case, files) => {
		const result = await publishedVersions(base, fakeBucket(files));
		expect(result.ok).toBe(false);
	});
});
