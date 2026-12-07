/**
 * Tests of reading the latest release from GitHub, against a fake `fetch` that answers like
 * GitHub's API: no release yet, the latest release's manifest, and every failure that must stop
 * the build.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { releasesRepositorySchema } from '#lib/configuration/website-configuration.ts';
import releaseFixture from '../../../tests/fixtures/release.json';
import { latestReleaseFromGitHub, type Fetch } from './github-release.ts';

const repository = v.parse(releasesRepositorySchema, 'rayan-mazouz/stargazing.tv-releases');
const API = 'https://api.github.com/repos/rayan-mazouz/stargazing.tv-releases';
const MANIFEST_URL =
	'https://github.com/rayan-mazouz/stargazing.tv-releases/releases/download/v1.4.0/release.json';

/** GitHub's answers, by URL: a status and a JSON body. */
type Answers = Readonly<Record<string, { readonly status: number; readonly body: unknown }>>;

/** What a repository with one release, v1.4.0 and its manifest, answers. */
const ONE_RELEASE: Answers = {
	[`${API}/releases?per_page=1`]: { status: 200, body: [{ tag_name: 'v1.4.0' }] },
	[`${API}/releases/latest`]: {
		status: 200,
		body: {
			tag_name: 'v1.4.0',
			assets: [
				{ name: 'stargazing-1.4.0.apk', browser_download_url: 'https://example.com/a.apk' },
				{ name: 'release.json', browser_download_url: MANIFEST_URL }
			]
		}
	},
	[MANIFEST_URL]: { status: 200, body: releaseFixture }
};

/** A fake `fetch` serving `answers`, which records the requests it gets. */
function fakeFetch(answers: Answers): {
	readonly fetch: Fetch;
	readonly requests: { url: string; headers: Record<string, string> }[];
} {
	const requests: { url: string; headers: Record<string, string> }[] = [];
	const fetch: Fetch = (url, init) => {
		const headers = new Headers(init.headers);
		requests.push({ url, headers: Object.fromEntries(headers) });
		const answer = answers[url];
		if (answer === undefined) return Promise.reject(new TypeError('fetch failed'));
		return Promise.resolve(new Response(JSON.stringify(answer.body), { status: answer.status }));
	};
	return { fetch, requests };
}

describe('latestReleaseFromGitHub', () => {
	it('reads the latest release manifest', async () => {
		const { fetch } = fakeFetch(ONE_RELEASE);
		expect(await latestReleaseFromGitHub(repository, undefined, fetch)).toEqual({
			ok: true,
			value: releaseFixture
		});
	});

	it('says there is no release only when the release list is empty', async () => {
		const { fetch, requests } = fakeFetch({
			[`${API}/releases?per_page=1`]: { status: 200, body: [] }
		});
		expect(await latestReleaseFromGitHub(repository, undefined, fetch)).toEqual({
			ok: true,
			value: undefined
		});
		expect(requests).toHaveLength(1);
	});

	it('sends the token to the API only', async () => {
		const { fetch, requests } = fakeFetch(ONE_RELEASE);
		await latestReleaseFromGitHub(repository, 'secret-token', fetch);
		expect(requests.map((request) => request.headers['authorization'])).toEqual([
			'Bearer secret-token',
			'Bearer secret-token',
			undefined
		]);
	});

	it.each([
		['a missing repository', { [`${API}/releases?per_page=1`]: { status: 404, body: {} } }],
		[
			'a rate limit',
			{ [`${API}/releases?per_page=1`]: { status: 403, body: { message: 'rate limit' } } }
		],
		[
			'a release list that is not a list',
			{ [`${API}/releases?per_page=1`]: { status: 200, body: {} } }
		],
		[
			'releases but no latest one (prereleases only)',
			{ [`${API}/releases/latest`]: { status: 404, body: {} } }
		],
		[
			'a latest release without its manifest',
			{ [`${API}/releases/latest`]: { status: 200, body: { tag_name: 'v1.4.0', assets: [] } } }
		],
		[
			'a manifest outside the releases repository',
			{
				[`${API}/releases/latest`]: {
					status: 200,
					body: {
						tag_name: 'v1.4.0',
						assets: [
							{
								name: 'release.json',
								browser_download_url:
									'https://github.com/someone/else/releases/download/v1.4.0/release.json'
							}
						]
					}
				}
			}
		],
		['a manifest that fails to download', { [MANIFEST_URL]: { status: 500, body: {} } }],
		['an invalid manifest', { [MANIFEST_URL]: { status: 200, body: { format: 'other' } } }],
		[
			'a manifest of another version than the release',
			{ [MANIFEST_URL]: { status: 200, body: { ...releaseFixture, release: '1.3.0' } } }
		]
	])('fails on %s', async (_case, changes) => {
		const { fetch } = fakeFetch({ ...ONE_RELEASE, ...changes });
		const result = await latestReleaseFromGitHub(repository, 'secret-token', fetch);
		expect(result.ok).toBe(false);
		expect(JSON.stringify(result)).not.toContain('secret-token');
	});

	it('fails when GitHub cannot be reached', async () => {
		const { fetch } = fakeFetch({});
		expect(await latestReleaseFromGitHub(repository, undefined, fetch)).toEqual({
			ok: false,
			error: `${API}/releases?per_page=1: fetch failed`
		});
	});
});
