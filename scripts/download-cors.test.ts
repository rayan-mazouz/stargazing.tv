/**
 * Tests of the download bucket's CORS policy: the policy written, and that deploying again keeps
 * it, rewrites it when it differs, and creates it when the bucket has none, against a fake
 * Cloudflare API.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { CloudflareApiError, type CloudflareCall } from './cloudflare-api.ts';
import { downloadCorsPolicy, ensureDownloadCors } from './download-cors.ts';

const ACCOUNT = 'account-1';
const BUCKET = 'stargazing-downloads';
const PATH = `/accounts/${ACCOUNT}/r2/buckets/${BUCKET}/cors`;
const WEBSITE = 'https://stargazing.tv';

const EXPECTED_POLICY = {
	rules: [
		{ id: 'stargazing-website', allowed: { methods: ['GET'], origins: ['https://stargazing.tv'] } }
	]
};

interface Call {
	readonly path: string;
	readonly method: string;
	readonly body: unknown;
}

/** A fake API whose bucket has `policy` (none when `undefined`), and which accepts every write. */
function bucketWithPolicy(policy: unknown): {
	readonly call: CloudflareCall;
	readonly calls: Call[];
} {
	const calls: Call[] = [];
	const call: CloudflareCall = (path, schema, init = {}) => {
		const method = init.method ?? 'GET';
		calls.push({ path, method, body: init.body });
		if (method !== 'GET') return Promise.resolve(v.parse(schema, null));
		if (policy === undefined) {
			return Promise.reject(
				new CloudflareApiError(path, 404, [
					{ code: 10059, message: 'The CORS configuration does not exist.' }
				])
			);
		}
		return Promise.resolve(v.parse(schema, policy));
	};
	return { call, calls };
}

function writes(calls: readonly Call[]): Call[] {
	return calls.filter((call) => call.method !== 'GET');
}

const ignoreSteps = (): void => undefined;

describe('downloadCorsPolicy', () => {
	it('allows GET from the website, and nothing else', () => {
		expect(downloadCorsPolicy(WEBSITE)).toStrictEqual(EXPECTED_POLICY);
	});
});

describe('ensureDownloadCors', () => {
	it('writes our policy when the bucket has none', async () => {
		const { call, calls } = bucketWithPolicy(undefined);
		await ensureDownloadCors(ACCOUNT, BUCKET, WEBSITE, ignoreSteps, call);
		expect(writes(calls)).toStrictEqual([{ path: PATH, method: 'PUT', body: EXPECTED_POLICY }]);
	});

	it('changes nothing when the policy is already ours', async () => {
		const { call, calls } = bucketWithPolicy({
			rules: [
				{
					...EXPECTED_POLICY.rules[0],
					allowed: { ...EXPECTED_POLICY.rules[0]?.allowed, headers: [] }
				}
			]
		});
		await ensureDownloadCors(ACCOUNT, BUCKET, WEBSITE, ignoreSteps, call);
		expect(writes(calls)).toStrictEqual([]);
	});

	it.each([
		[
			'another origin',
			{ rules: [{ id: 'stargazing-website', allowed: { methods: ['GET'], origins: ['*'] } }] }
		],
		[
			'another method',
			{
				rules: [
					{ id: 'stargazing-website', allowed: { methods: ['GET', 'PUT'], origins: [WEBSITE] } }
				]
			}
		],
		[
			'a header',
			{
				rules: [
					{
						id: 'stargazing-website',
						allowed: { methods: ['GET'], origins: [WEBSITE], headers: ['Range'] }
					}
				]
			}
		],
		[
			'a rule added by hand',
			{
				rules: [
					...EXPECTED_POLICY.rules,
					{ allowed: { methods: ['GET'], origins: ['https://example.com'] } }
				]
			}
		],
		['no rule', { rules: [] }]
	])('replaces a policy with %s', async (_case, policy) => {
		const { call, calls } = bucketWithPolicy(policy);
		await ensureDownloadCors(ACCOUNT, BUCKET, WEBSITE, ignoreSteps, call);
		expect(writes(calls)).toStrictEqual([{ path: PATH, method: 'PUT', body: EXPECTED_POLICY }]);
	});

	it('names the permission the token lacks when it is refused', async () => {
		const call: CloudflareCall = (path) =>
			Promise.reject(
				new CloudflareApiError(path, 403, [{ code: 10000, message: 'Authentication error' }])
			);
		await expect(ensureDownloadCors(ACCOUNT, BUCKET, WEBSITE, ignoreSteps, call)).rejects.toThrow(
			'Workers R2 Storage › Edit'
		);
	});
});
