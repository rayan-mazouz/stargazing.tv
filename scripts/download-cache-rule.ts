/**
 * Makes sure the download domain's feeds are cached at Cloudflare's edge, for `just deploy`: one
 * Cache Rule of ours, in the zone's `http_request_cache_settings` phase, so the update checks of
 * every installed app read the feeds from the cache rather than from R2, whose reads past the free
 * allowance are billed.
 * Cloudflare caches no `.json` or `.yml` by default; the builds' own files (versioned, never
 * changed) are left to its usual caching. The apps ask for the feeds at a plain address (the
 * desktop app's `feed-provider.ts` drops electron-updater's `noCache` query), so the cache answers.
 *
 * The rule is found by its fixed `ref` (or, failing that, its fixed description): it is created
 * when missing, rewritten when it differs, and left alone when it matches. No other rule of the
 * zone is read for anything but finding ours, and none is ever changed.
 * @module
 */

import * as v from 'valibot';
import { CloudflareApiError, cloudflare, type CloudflareCall } from './cloudflare-api.ts';

/** The phase whose rules set the cache settings. */
const PHASE = 'http_request_cache_settings';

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
export interface FeedCacheRule {
	readonly ref: string;
	readonly description: string;
	readonly expression: string;
	readonly action: 'set_cache_settings';
	readonly action_parameters: unknown;
	readonly enabled: true;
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

const ruleSchema = v.object({
	id: v.string(),
	ref: v.optional(v.string()),
	description: v.optional(v.string()),
	expression: v.optional(v.string()),
	action: v.optional(v.string()),
	action_parameters: v.optional(v.unknown()),
	enabled: v.optional(v.boolean())
});

type Rule = v.InferOutput<typeof ruleSchema>;

const rulesetSchema = v.object({ id: v.string(), rules: v.optional(v.array(ruleSchema)) });

/** `value` as JSON with every object's keys sorted, so two values compare by content. */
function canonicalJson(value: unknown): string {
	return JSON.stringify(value, (_key, item: unknown) => {
		if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;
		return Object.fromEntries(
			Object.entries(item).sort(([left], [right]) => left.localeCompare(right))
		);
	});
}

function matches(existing: Rule, wanted: FeedCacheRule): boolean {
	return (
		existing.ref === wanted.ref &&
		existing.description === wanted.description &&
		existing.expression === wanted.expression &&
		existing.action === wanted.action &&
		existing.enabled === wanted.enabled &&
		canonicalJson(existing.action_parameters) === canonicalJson(wanted.action_parameters)
	);
}

/** The zone's entry point ruleset of the phase, or `undefined` when the zone has none yet. */
async function entryPoint(
	zone: string,
	call: CloudflareCall
): Promise<v.InferOutput<typeof rulesetSchema> | undefined> {
	try {
		return await call(`/zones/${zone}/rulesets/phases/${PHASE}/entrypoint`, rulesetSchema);
	} catch (error) {
		if (error instanceof CloudflareApiError && error.status === 404) return undefined;
		throw error;
	}
}

async function writeRule(
	zone: string,
	host: string,
	step: (message: string) => void,
	call: CloudflareCall
): Promise<void> {
	const wanted = feedCacheRule(host);
	const ruleset = await entryPoint(zone, call);
	if (ruleset === undefined) {
		step(`Creating the zone's cache rules, with the feed rule for ${host}`);
		await call(`/zones/${zone}/rulesets`, v.object({ id: v.string() }), {
			method: 'POST',
			body: { name: 'default', kind: 'zone', phase: PHASE, rules: [wanted] }
		});
		return;
	}
	const ours = (ruleset.rules ?? []).filter(
		(rule) => rule.ref === wanted.ref || rule.description === wanted.description
	);
	const [existing, ...others] = ours;
	if (others.length > 0) {
		throw new Error(
			`The zone has ${String(ours.length)} cache rules named "${wanted.description}": delete all but one in the dashboard (Caching → Cache Rules), then deploy again`
		);
	}
	if (existing === undefined) {
		step(`Adding the cache rule for ${host}'s feeds`);
		await call(`/zones/${zone}/rulesets/${ruleset.id}/rules`, v.object({ id: v.string() }), {
			method: 'POST',
			body: wanted
		});
		return;
	}
	if (matches(existing, wanted)) {
		step(`Cache rule for ${host}'s feeds`);
		return;
	}
	step(`Updating the cache rule for ${host}'s feeds`);
	await call(
		`/zones/${zone}/rulesets/${ruleset.id}/rules/${existing.id}`,
		v.object({ id: v.string() }),
		{ method: 'PATCH', body: wanted }
	);
}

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
	try {
		await writeRule(zone, host, step, call);
	} catch (error) {
		if (error instanceof CloudflareApiError && (error.status === 401 || error.status === 403)) {
			throw new Error(
				`The Cloudflare API token may not edit the zone's cache rules: it needs Zone › Cache Rules › Edit on the download domain's zone (see the README's setup).\n${error.message}`,
				{ cause: error }
			);
		}
		throw error;
	}
}
