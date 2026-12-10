/**
 * The backend's rate limiting rule, for `just deploy`: one rule of ours in the zone's
 * `http_ratelimit` phase that blocks, for 10 seconds, an address sending far more requests to the
 * backend than any network of real users could (docs/architecture/backend.md, The rate limiting
 * rule). It stops a flood before it reaches the Worker, whose daily requests are a free allowance;
 * the backend's own limits per network (its rate limiting binding) and budgets do the rest.
 *
 * The free plan allows one such rule, matching on the path only, counting requests per address
 * (and Cloudflare location) over a fixed 10 s, and blocking for 10 s. The path can't tell the
 * backend's host from the website's and the download bucket's (all in the zone), so the rule
 * matches the backend's version prefix, which no other host of the zone serves, and the only
 * paths the Worker's route runs it on (`backend/wrangler.jsonc`). Kept by
 * `zone-rule.ts`, like the download feeds' cache rule.
 * @module
 */

import { cloudflare, type CloudflareCall } from './cloudflare-api.ts';
import { ensureZoneRule, type ZoneRule, type ZoneRulePhase } from './zone-rule.ts';

/** Our rule's fixed reference and description, which find it among the zone's rules. */
export const BACKEND_RATE_LIMIT_RULE_REF = 'stargazing_backend_requests';
export const BACKEND_RATE_LIMIT_RULE_DESCRIPTION =
	'stargazing.tv: block an address flooding the backend (managed by just deploy)';

/**
 * The backend's paths: every route is under its protocol version's prefix (`/v0/`,
 * `packages/room-protocol/src/version.ts`), the Worker's route in `backend/wrangler.jsonc` (its
 * tests check both agree). A later version adds its prefix here and there, and keeps this one
 * while the backend still answers it.
 */
export const BACKEND_PATH_PATTERN = '/v0/*';

/** The free plan's only counting period and mitigation timeout, in seconds. */
export const RATE_LIMIT_PERIOD_SECONDS = 10;

/**
 * The requests one address may send the backend in a period: 30 a second, far above what a
 * network of real users sends. The backend's own limit admits 120 sockets a minute from one
 * network (each socket is one request, its messages none), which could all come within one period,
 * plus a few rooms created with their preflights; 300 leaves room for dozens of devices behind one
 * address (a school, a mobile carrier) retrying at once, each at most four times in 10 s.
 */
export const REQUESTS_PER_PERIOD = 300;

/** The rule as we write it. */
export interface BackendRateLimitRule extends ZoneRule {
	readonly action: 'block';
	readonly ratelimit: {
		readonly characteristics: readonly string[];
		readonly period: number;
		readonly requests_per_period: number;
		readonly mitigation_timeout: number;
	};
}

/** Our rule: requests to the backend's paths, counted per address and Cloudflare location. */
export function backendRateLimitRule(): BackendRateLimitRule {
	return {
		ref: BACKEND_RATE_LIMIT_RULE_REF,
		description: BACKEND_RATE_LIMIT_RULE_DESCRIPTION,
		expression: `(http.request.uri.path wildcard "${BACKEND_PATH_PATTERN}")`,
		action: 'block',
		ratelimit: {
			// Cloudflare counts per location always; the address is the free plan's one characteristic.
			characteristics: ['cf.colo.id', 'ip.src'],
			period: RATE_LIMIT_PERIOD_SECONDS,
			requests_per_period: REQUESTS_PER_PERIOD,
			mitigation_timeout: RATE_LIMIT_PERIOD_SECONDS
		},
		enabled: true
	};
}

/** The rate limiting rules' phase, as `ensureZoneRule` finds and names it. */
const RATE_LIMITING_RULES: ZoneRulePhase = {
	phase: 'http_ratelimit',
	rulesName: 'rate limiting rules',
	dashboardPath: 'Security → WAF → Rate limiting rules',
	permission: 'Zone › Zone WAF › Edit',
	// The free plan allows one: ours.
	maxOtherRules: 0
};

/**
 * Makes sure the zone `zone` (which holds the backend's host) has our rate limiting rule; a dry
 * run only reports what it would write.
 *
 * @throws {Error} When a step fails, naming the permission the token lacks when it is refused.
 */
export async function ensureBackendRateLimitRule(
	zone: string,
	step: (message: string) => void,
	options: { readonly dryRun?: boolean; readonly call?: CloudflareCall } = {}
): Promise<void> {
	await ensureZoneRule(
		zone,
		RATE_LIMITING_RULES,
		backendRateLimitRule(),
		"the backend's rate limiting rule",
		{
			step,
			dryRun: options.dryRun ?? false,
			call: options.call ?? cloudflare
		}
	);
}
