/**
 * Keeps one rule of ours in a zone's phase entry point ruleset (Cloudflare's Rulesets API), for
 * `just deploy`: the cache rule of the download feeds and the backend's rate limiting rule. The
 * rule is found by its fixed `ref` (or, failing that, its fixed description): it is created when
 * missing, rewritten when it differs, and left alone when it matches. No other rule of the zone is
 * read for anything but finding ours, and none is ever changed. A dry run reads and reports what
 * it would write, and writes nothing.
 * @module
 */

import * as v from 'valibot';
import { CloudflareApiError, type CloudflareCall } from './cloudflare-api.ts';

/** The fields of a rule we write: those that find it, and what it does. */
export interface ZoneRule {
	readonly ref: string;
	readonly description: string;
	readonly expression: string;
	readonly action: string;
	readonly enabled: true;
}

/** Where a rule lives, and how messages name it. */
export interface ZoneRulePhase {
	/** The phase, as the API names it (`http_request_cache_settings`, `http_ratelimit`). */
	readonly phase: string;
	/** The phase's rules, as the dashboard names them (`cache rules`). */
	readonly rulesName: string;
	/** Where the dashboard lists them (`Caching → Cache Rules`). */
	readonly dashboardPath: string;
	/** The token permission that edits them (`Zone › Cache Rules › Edit`). */
	readonly permission: string;
	/**
	 * The most rules of others the phase may hold besides ours, when the plan limits the phase's
	 * rules (the free plan allows one rate limiting rule): adding ours is refused beyond it.
	 */
	readonly maxOtherRules?: number;
}

/** How a deploy runs: reporting each step, writing or not, through which API. */
export interface ZoneRuleRun {
	readonly step: (message: string) => void;
	readonly dryRun?: boolean;
	readonly call: CloudflareCall;
}

const ruleSchema = v.looseObject({
	id: v.string(),
	ref: v.optional(v.string()),
	description: v.optional(v.string())
});

type Rule = v.InferOutput<typeof ruleSchema>;

const rulesetSchema = v.object({ id: v.string(), rules: v.optional(v.array(ruleSchema)) });

/**
 * Whether `existing` holds `wanted`: every field of every object `wanted` sets is the same (in any
 * key order), arrays as sets (a rule's lists, such as a rate limit's characteristics, have no
 * order Cloudflare keeps); fields Cloudflare adds of its own (`version`, defaults) are ignored.
 */
export function holds(existing: unknown, wanted: unknown): boolean {
	if (Array.isArray(wanted)) {
		return (
			Array.isArray(existing) &&
			existing.length === wanted.length &&
			wanted.every((item) => existing.some((candidate) => holds(candidate, item))) &&
			existing.every((candidate) => wanted.some((item) => holds(candidate, item)))
		);
	}
	if (wanted !== null && typeof wanted === 'object') {
		if (existing === null || typeof existing !== 'object' || Array.isArray(existing)) return false;
		const fields = new Map(Object.entries(existing));
		return Object.entries(wanted).every(([key, value]) => holds(fields.get(key), value));
	}
	return Object.is(existing, wanted);
}

/** The zone's entry point ruleset of `phase`, or `undefined` when the zone has none yet. */
async function entryPoint(
	zone: string,
	phase: string,
	call: CloudflareCall
): Promise<v.InferOutput<typeof rulesetSchema> | undefined> {
	try {
		return await call(`/zones/${zone}/rulesets/phases/${phase}/entrypoint`, rulesetSchema);
	} catch (error) {
		if (error instanceof CloudflareApiError && error.status === 404) return undefined;
		throw error;
	}
}

async function writeRule(
	zone: string,
	place: ZoneRulePhase,
	wanted: ZoneRule,
	label: string,
	{ step, dryRun = false, call }: ZoneRuleRun
): Promise<void> {
	const change = (message: string): boolean => {
		step(dryRun ? `${message} (dry run: not written)` : message);
		return !dryRun;
	};
	const ruleset = await entryPoint(zone, place.phase, call);
	if (ruleset === undefined) {
		if (!change(`Creating the zone's ${place.rulesName}, with ${label}`)) return;
		await call(`/zones/${zone}/rulesets`, v.object({ id: v.string() }), {
			method: 'POST',
			body: { name: 'default', kind: 'zone', phase: place.phase, rules: [wanted] }
		});
		return;
	}
	const rules: readonly Rule[] = ruleset.rules ?? [];
	const isOurs = (rule: Rule): boolean =>
		rule.ref === wanted.ref || rule.description === wanted.description;
	const ours = rules.filter(isOurs);
	const [existing, ...others] = ours;
	if (others.length > 0) {
		throw new Error(
			`The zone has ${String(ours.length)} ${place.rulesName} named "${wanted.description}": delete all but one in the dashboard (${place.dashboardPath}), then deploy again`
		);
	}
	if (existing === undefined) {
		const foreign = rules.length;
		if (place.maxOtherRules !== undefined && foreign > place.maxOtherRules) {
			throw new Error(
				`The zone's ${place.rulesName} already hold ${String(foreign)} rules of others, and its plan allows no more: delete them in the dashboard (${place.dashboardPath}), then deploy again`
			);
		}
		if (!change(`Adding ${label}`)) return;
		await call(`/zones/${zone}/rulesets/${ruleset.id}/rules`, v.object({ id: v.string() }), {
			method: 'POST',
			body: wanted
		});
		return;
	}
	if (holds(existing, wanted)) {
		step(`${label.charAt(0).toUpperCase()}${label.slice(1)}: as it should be`);
		return;
	}
	if (!change(`Updating ${label}`)) return;
	await call(
		`/zones/${zone}/rulesets/${ruleset.id}/rules/${existing.id}`,
		v.object({ id: v.string() }),
		{ method: 'PATCH', body: wanted }
	);
}

/**
 * Makes sure the zone `zone` holds `wanted`, our one rule of `place`'s phase, named `label` in
 * the steps reported.
 *
 * @throws {Error} When a step fails, naming the permission the token lacks when it is refused.
 */
export async function ensureZoneRule(
	zone: string,
	place: ZoneRulePhase,
	wanted: ZoneRule,
	label: string,
	run: ZoneRuleRun
): Promise<void> {
	try {
		await writeRule(zone, place, wanted, label, run);
	} catch (error) {
		if (error instanceof CloudflareApiError && (error.status === 401 || error.status === 403)) {
			throw new Error(
				`The Cloudflare API token may not edit the zone's ${place.rulesName}: it needs ${place.permission} on the zone (see the README's setup).\n${error.message}`,
				{ cause: error }
			);
		}
		throw error;
	}
}
