/**
 * Tests of the download feeds' cache rule: the rule written, and that deploying again finds our
 * rule among the zone's others and only ever creates, rewrites or keeps that one, against a fake
 * Cloudflare API.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { CloudflareApiError, type CloudflareCall } from './cloudflare-api.ts';
import { ensureFeedCacheRule, feedCacheRule } from './download-cache-rule.ts';

const ZONE = 'zone-1';
const HOST = 'download.stargazing.tv';
const ENTRY_POINT = `/zones/${ZONE}/rulesets/phases/http_request_cache_settings/entrypoint`;

const EXPECTED_RULE = {
	ref: 'stargazing_download_feeds',
	description: 'stargazing.tv: cache the download feeds at the edge (managed by just deploy)',
	expression:
		'(http.host eq "download.stargazing.tv" and http.request.uri.path in {"/release.json" "/android.json" "/latest.yml" "/latest-mac.yml" "/latest-linux.yml" "/latest-linux-arm64.yml"})',
	action: 'set_cache_settings',
	action_parameters: {
		cache: true,
		edge_ttl: { mode: 'override_origin', default: 7200 },
		browser_ttl: { mode: 'override_origin', default: 300 }
	},
	enabled: true
};

/** Another rule of the zone, which must never be written. */
const OTHER_RULE = {
	id: 'other',
	ref: 'someone_else',
	description: 'Cache the images',
	expression: '(http.host eq "images.stargazing.tv")',
	action: 'set_cache_settings',
	action_parameters: { cache: true },
	enabled: true
};

interface Call {
	readonly path: string;
	readonly method: string;
	readonly body: unknown;
}

/**
 * A fake API: `answer` gives each call's result, or throws as Cloudflare would. Every call is
 * recorded.
 */
function fakeApi(answer: (path: string, method: string) => unknown): {
	readonly call: CloudflareCall;
	readonly calls: Call[];
} {
	const calls: Call[] = [];
	const call: CloudflareCall = (path, schema, init = {}) => {
		const method = init.method ?? 'GET';
		calls.push({ path, method, body: init.body });
		try {
			return Promise.resolve(v.parse(schema, answer(path, method)));
		} catch (error) {
			return Promise.reject(error instanceof Error ? error : new Error(String(error)));
		}
	};
	return { call, calls };
}

/** A fake API whose entry point holds `rules`, and which accepts every write. */
function zoneWithRules(rules: readonly unknown[]): ReturnType<typeof fakeApi> {
	return fakeApi((path, method) => {
		if (method === 'GET' && path === ENTRY_POINT) return { id: 'ruleset-1', rules };
		if (method !== 'GET') return { id: 'written' };
		throw new CloudflareApiError(path, 404, [{ code: 7003, message: 'Not found' }]);
	});
}

function writes(calls: readonly Call[]): Call[] {
	return calls.filter((call) => call.method !== 'GET');
}

const ignoreSteps = (): void => undefined;

describe('feedCacheRule', () => {
	it('caches exactly the feeds of the download host, with no cache key of its own', () => {
		expect(feedCacheRule(HOST)).toStrictEqual(EXPECTED_RULE);
	});

	it.each([['download.stargazing.tv" or true or "'], ['Download.stargazing.tv'], ['localhost']])(
		'refuses %s, which is not a plain host name',
		(host) => {
			expect(() => feedCacheRule(host)).toThrow('Not a host name');
		}
	);
});

describe('ensureFeedCacheRule', () => {
	it("creates the zone's entry point with our rule when the zone has none", async () => {
		const { call, calls } = fakeApi((path, method) => {
			if (method === 'POST') return { id: 'ruleset-1' };
			throw new CloudflareApiError(path, 404, [{ code: 10003, message: 'Not found' }]);
		});
		await ensureFeedCacheRule(ZONE, HOST, ignoreSteps, call);
		expect(writes(calls)).toStrictEqual([
			{
				path: `/zones/${ZONE}/rulesets`,
				method: 'POST',
				body: {
					name: 'default',
					kind: 'zone',
					phase: 'http_request_cache_settings',
					rules: [EXPECTED_RULE]
				}
			}
		]);
	});

	it('adds our rule after the zone’s other rules, touching none of them', async () => {
		const { call, calls } = zoneWithRules([OTHER_RULE]);
		await ensureFeedCacheRule(ZONE, HOST, ignoreSteps, call);
		expect(writes(calls)).toStrictEqual([
			{ path: `/zones/${ZONE}/rulesets/ruleset-1/rules`, method: 'POST', body: EXPECTED_RULE }
		]);
	});

	it('adds our rule to an entry point without rules', async () => {
		const { call, calls } = fakeApi((path, method) =>
			method === 'GET' ? { id: 'ruleset-1' } : { id: 'written' }
		);
		await ensureFeedCacheRule(ZONE, HOST, ignoreSteps, call);
		expect(writes(calls)).toStrictEqual([
			{ path: `/zones/${ZONE}/rulesets/ruleset-1/rules`, method: 'POST', body: EXPECTED_RULE }
		]);
	});

	it('changes nothing when our rule is already as it should be', async () => {
		const { call, calls } = zoneWithRules([
			OTHER_RULE,
			{
				...EXPECTED_RULE,
				id: 'ours',
				// Cloudflare may answer with the keys in another order, and with fields of its own.
				action_parameters: {
					browser_ttl: { default: 300, mode: 'override_origin' },
					edge_ttl: { default: 7200, mode: 'override_origin' },
					cache: true
				},
				version: '3',
				last_updated: '2026-12-01T00:00:00Z'
			}
		]);
		await ensureFeedCacheRule(ZONE, HOST, ignoreSteps, call);
		expect(writes(calls)).toStrictEqual([]);
	});

	it.each([
		['its TTL changed', { action_parameters: { cache: true } }],
		['it was disabled', { enabled: false }],
		['its expression changed', { expression: '(http.host eq "download.stargazing.tv")' }],
		['it lost its reference', { ref: undefined }]
	])('rewrites only our rule when %s', async (_case, change) => {
		const { call, calls } = zoneWithRules([
			OTHER_RULE,
			{ ...EXPECTED_RULE, id: 'ours', ...change }
		]);
		await ensureFeedCacheRule(ZONE, HOST, ignoreSteps, call);
		expect(writes(calls)).toStrictEqual([
			{
				path: `/zones/${ZONE}/rulesets/ruleset-1/rules/ours`,
				method: 'PATCH',
				body: EXPECTED_RULE
			}
		]);
	});

	it('finds our rule by its reference when its description was edited', async () => {
		const { call, calls } = zoneWithRules([
			{ ...EXPECTED_RULE, id: 'ours', description: 'renamed by hand' }
		]);
		await ensureFeedCacheRule(ZONE, HOST, ignoreSteps, call);
		expect(writes(calls)).toStrictEqual([
			{
				path: `/zones/${ZONE}/rulesets/ruleset-1/rules/ours`,
				method: 'PATCH',
				body: EXPECTED_RULE
			}
		]);
	});

	it('writes nothing when two rules claim to be ours', async () => {
		const { call, calls } = zoneWithRules([
			{ ...EXPECTED_RULE, id: 'first' },
			{ ...EXPECTED_RULE, id: 'second', ref: 'copy' }
		]);
		await expect(ensureFeedCacheRule(ZONE, HOST, ignoreSteps, call)).rejects.toThrow(
			'The zone has 2 cache rules named'
		);
		expect(writes(calls)).toStrictEqual([]);
	});

	it('names the permission the token lacks when it is refused', async () => {
		const { call } = fakeApi((path) => {
			throw new CloudflareApiError(path, 403, [{ code: 10000, message: 'Authentication error' }]);
		});
		await expect(ensureFeedCacheRule(ZONE, HOST, ignoreSteps, call)).rejects.toThrow(
			'Zone › Cache Rules › Edit'
		);
	});

	it('passes on any other failure', async () => {
		const { call } = fakeApi((path) => {
			throw new CloudflareApiError(path, 500, [{ code: 10001, message: 'Internal error' }]);
		});
		await expect(ensureFeedCacheRule(ZONE, HOST, ignoreSteps, call)).rejects.toThrow(
			'failed (500)'
		);
	});
});
