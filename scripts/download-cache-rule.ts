/**
 * Makes sure the download domain's feeds are cached at Cloudflare's edge, for `just deploy`: one
 * Cache Rule of ours, in the zone's `http_request_cache_settings` phase, so the update checks of
 * every installed app read the feeds from the cache rather than from R2, whose reads past the free
 * allowance are billed.
 * Cloudflare caches no `.json` or `.yml` by default; the builds' own files (versioned, never
 * changed) are left to its usual caching. The apps ask for the feeds at a plain address (the
 * desktop app's `feed-provider.ts` drops electron-updater's `noCache` query), so the cache answers.
 *
 * The rule is kept by `zone-rule.ts`: found by its fixed `ref` or description, created when
 * missing, rewritten when it differs, and no other rule of the zone ever changed.
 * @module
 */

import { cloudflare, type CloudflareCall } from './cloudflare-api.ts';
import { ensureZoneRule, type ZoneRule, type ZoneRulePhase } from './zone-rule.ts';

/** Our rule's fixed reference and description, which find it among the zone's rules. */
export const FEED_CACHE_RULE_REF = 'stargazing_download_feeds';
export const FEED_CACHE_RULE_DESCRIPTION =
	'stargazing.tv: cache the download feeds at the edge (managed by just deploy)';

/**
 * The extensions of the bucket's files that change over time: the manifest, the Android feed and
 * the invite pointers (`.json`), and electron-updater's feeds (`.yml`), all under the app path
 * but the pointers. Matching by extension keeps the app path, a secret, out of the rule; the
 * builds' own files (versioned, never changed) have other extensions.
 */
export const FEED_EXTENSIONS = ['json', 'yml'] as const;

/**
 * How long the edge keeps a feed: the shortest Edge TTL a rule may set on the free plan. The
 * release recipe purges the feeds right after uploading them, so a new release is seen at once.
 */
export const FEED_EDGE_TTL_SECONDS = 2 * 60 * 60;

/** How long an app may keep a feed it read, so an update check never waits on an old copy long. */
export const FEED_BROWSER_TTL_SECONDS = 5 * 60;

/** A host as `URL` gives it: lower-case labels of letters, digits and hyphens. */
const HOST_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** The rule as we write it. */
export interface FeedCacheRule extends ZoneRule {
	readonly action: 'set_cache_settings';
	readonly action_parameters: unknown;
}

/**
 * Our rule for `host`. It sets no cache key, so Cloudflare's default key applies, which includes
 * the whole query string: the release recipe, Daily maintenance and the website's download page
 * read with a query string of their own, which the cache has never seen, and so always get the
 * bucket's current copy.
 *
 * @throws {Error} When `host` isn't a plain host name, which the expression could not hold safely.
 */
export function feedCacheRule(host: string): FeedCacheRule {
	if (!HOST_PATTERN.test(host)) throw new Error(`Not a host name: ${host}`);
	const extensions = FEED_EXTENSIONS.map((extension) => `"${extension}"`).join(' ');
	return {
		ref: FEED_CACHE_RULE_REF,
		description: FEED_CACHE_RULE_DESCRIPTION,
		expression: `(http.host eq "${host}" and http.request.uri.path.extension in {${extensions}})`,
		action: 'set_cache_settings',
		action_parameters: {
			cache: true,
			edge_ttl: { mode: 'override_origin', default: FEED_EDGE_TTL_SECONDS },
			browser_ttl: { mode: 'override_origin', default: FEED_BROWSER_TTL_SECONDS }
		},
		enabled: true
	};
}

/** The cache rules' phase, as `ensureZoneRule` finds and names it. */
const CACHE_RULES: ZoneRulePhase = {
	phase: 'http_request_cache_settings',
	rulesName: 'cache rules',
	dashboardPath: 'Caching → Cache Rules',
	permission: 'Zone › Cache Rules › Edit'
};

/**
 * Makes sure the zone `zone` caches `host`'s feeds at the edge, with our one rule.
 *
 * @throws {Error} When a step fails, naming the permission the token lacks when it is refused.
 */
export async function ensureFeedCacheRule(
	zone: string,
	host: string,
	step: (message: string) => void,
	call: CloudflareCall = cloudflare
): Promise<void> {
	await ensureZoneRule(
		zone,
		CACHE_RULES,
		feedCacheRule(host),
		`the cache rule for ${host}'s feeds`,
		{ step, call }
	);
}
