/**
 * Tests of the backend's rate limiting rule: the rule written, and that deploying again finds our
 * rule and only ever creates, rewrites or keeps that one, refusing to add it beside another rule
 * (the free plan allows one), and writing nothing on a dry run, against a fake Cloudflare API.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { ensureBackendRateLimitRule, backendRateLimitRule } from './backend-rate-limit-rule.ts';
import { CloudflareApiError } from './cloudflare-api.ts';
import { fakeApi, writes, zoneWithRules as zoneWithRulesAt } from './fake-cloudflare-api.ts';

const ZONE = 'zone-1';
const ENTRY_POINT = `/zones/${ZONE}/rulesets/phases/http_ratelimit/entrypoint`;

const EXPECTED_RULE = {
	ref: 'stargazing_backend_requests',
	description: 'stargazing.tv: block an address flooding the backend (managed by just deploy)',
	expression: '(http.request.uri.path wildcard "/v0/*")',
	action: 'block',
	ratelimit: {
		characteristics: ['cf.colo.id', 'ip.src'],
		period: 10,
		requests_per_period: 300,
		mitigation_timeout: 10
	},
	enabled: true
};

/** Another rate limiting rule of the zone. */
const OTHER_RULE = {
	id: 'other',
	ref: 'someone_else',
	description: 'Limit the login page',
	expression: '(http.request.uri.path eq "/login")',
	action: 'block',
	enabled: true
};

function zoneWithRules(rules: readonly unknown[]): ReturnType<typeof zoneWithRulesAt> {
	return zoneWithRulesAt(ENTRY_POINT, rules);
}

/** The steps reported, for the tests that read them. */
function recordedSteps(): { readonly steps: string[]; readonly step: (message: string) => void } {
	const steps: string[] = [];
	return { steps, step: (message) => steps.push(message) };
}

const ignoreSteps = (): void => undefined;

describe('backendRateLimitRule', () => {
	it("blocks an address over 300 requests to the backend's paths in 10 s, for 10 s", () => {
		expect(backendRateLimitRule()).toStrictEqual(EXPECTED_RULE);
	});
});

describe('ensureBackendRateLimitRule', () => {
	it("creates the zone's entry point with our rule when the zone has none", async () => {
		const { call, calls } = fakeApi((path, method) => {
			if (method === 'POST') return { id: 'ruleset-1' };
			throw new CloudflareApiError(path, 404, [{ code: 10003, message: 'Not found' }]);
		});
		await ensureBackendRateLimitRule(ZONE, ignoreSteps, { call });
		expect(writes(calls)).toStrictEqual([
			{
				path: `/zones/${ZONE}/rulesets`,
				method: 'POST',
				body: { name: 'default', kind: 'zone', phase: 'http_ratelimit', rules: [EXPECTED_RULE] }
			}
		]);
	});

	it('adds our rule to an entry point without rules', async () => {
		const { call, calls } = zoneWithRules([]);
		await ensureBackendRateLimitRule(ZONE, ignoreSteps, { call });
		expect(writes(calls)).toStrictEqual([
			{ path: `/zones/${ZONE}/rulesets/ruleset-1/rules`, method: 'POST', body: EXPECTED_RULE }
		]);
	});

	it("refuses to add our rule beside another, the free plan's only one, touching none", async () => {
		const { call, calls } = zoneWithRules([OTHER_RULE]);
		await expect(ensureBackendRateLimitRule(ZONE, ignoreSteps, { call })).rejects.toThrow(
			'already hold 1 rules of others'
		);
		expect(writes(calls)).toStrictEqual([]);
	});

	it('changes nothing when our rule is already as it should be', async () => {
		const { call, calls } = zoneWithRules([
			{
				...EXPECTED_RULE,
				id: 'ours',
				// Cloudflare may answer with the keys and lists in another order, and with fields of its
				// own.
				ratelimit: {
					mitigation_timeout: 10,
					requests_per_period: 300,
					period: 10,
					characteristics: ['ip.src', 'cf.colo.id'],
					requests_to_origin: false
				},
				version: '2',
				last_updated: '2026-12-01T00:00:00Z'
			}
		]);
		const { steps, step } = recordedSteps();
		await ensureBackendRateLimitRule(ZONE, step, { call });
		expect(writes(calls)).toStrictEqual([]);
		expect(steps).toStrictEqual(["The backend's rate limiting rule: as it should be"]);
	});

	it.each([
		[
			'its threshold changed',
			{ ratelimit: { ...EXPECTED_RULE.ratelimit, requests_per_period: 50 } }
		],
		[
			'it counts per location only',
			{ ratelimit: { ...EXPECTED_RULE.ratelimit, characteristics: ['cf.colo.id'] } }
		],
		[
			'it counts per another characteristic too',
			{
				ratelimit: {
					...EXPECTED_RULE.ratelimit,
					characteristics: ['cf.colo.id', 'ip.src', 'cf.unique_visitor_id']
				}
			}
		],
		['it was disabled', { enabled: false }],
		['its action changed', { action: 'log' }],
		['its expression changed', { expression: '(http.request.uri.path wildcard "/*")' }],
		['it lost its reference', { ref: undefined }]
	])('rewrites only our rule when %s', async (_case, change) => {
		const { call, calls } = zoneWithRules([{ ...EXPECTED_RULE, id: 'ours', ...change }]);
		await ensureBackendRateLimitRule(ZONE, ignoreSteps, { call });
		expect(writes(calls)).toStrictEqual([
			{ path: `/zones/${ZONE}/rulesets/ruleset-1/rules/ours`, method: 'PATCH', body: EXPECTED_RULE }
		]);
	});

	it('reports what it would write, and writes nothing, on a dry run', async () => {
		const { call, calls } = zoneWithRules([{ ...EXPECTED_RULE, id: 'ours', enabled: false }]);
		const { steps, step } = recordedSteps();
		await ensureBackendRateLimitRule(ZONE, step, { call, dryRun: true });
		expect(writes(calls)).toStrictEqual([]);
		expect(steps).toStrictEqual([
			"Updating the backend's rate limiting rule (dry run: not written)"
		]);
	});

	it('writes nothing when two rules claim to be ours', async () => {
		const { call, calls } = zoneWithRules([
			{ ...EXPECTED_RULE, id: 'first' },
			{ ...EXPECTED_RULE, id: 'second', ref: 'copy' }
		]);
		await expect(ensureBackendRateLimitRule(ZONE, ignoreSteps, { call })).rejects.toThrow(
			'The zone has 2 rate limiting rules named'
		);
		expect(writes(calls)).toStrictEqual([]);
	});

	it('names the permission the token lacks when it is refused', async () => {
		const { call } = fakeApi((path) => {
			throw new CloudflareApiError(path, 403, [{ code: 10000, message: 'Authentication error' }]);
		});
		await expect(ensureBackendRateLimitRule(ZONE, ignoreSteps, { call })).rejects.toThrow(
			'Zone › Zone WAF › Edit'
		);
	});
});
