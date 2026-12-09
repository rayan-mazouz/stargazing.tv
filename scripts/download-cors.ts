/**
 * Makes sure the download bucket lets the website read it, for `just deploy`: the bucket's CORS
 * policy allows `GET` from the website's origin, and nothing else. The download page reads an
 * invite code's pointer and the release manifest from the bucket in the visitor's browser, which
 * needs it; the app's shells read the bucket outside any page, where CORS doesn't apply. The
 * downloads themselves are plain navigations, which CORS doesn't cover either.
 *
 * The policy is read first and written only when it differs from ours. The bucket is the
 * project's alone, so ours is its whole policy: a rule added by hand is replaced.
 * @module
 */

import * as v from 'valibot';
import { CloudflareApiError, cloudflare, type CloudflareCall } from './cloudflare-api.ts';

/** Our rule's fixed id. */
export const CORS_RULE_ID = 'stargazing-website';

/** The bucket's CORS policy as we write it: one rule. */
export interface DownloadCorsPolicy {
	readonly rules: readonly [
		{
			readonly id: string;
			readonly allowed: { readonly methods: readonly ['GET']; readonly origins: readonly [string] };
		}
	];
}

/** Our policy, for the website at `websiteOrigin`. */
export function downloadCorsPolicy(websiteOrigin: string): DownloadCorsPolicy {
	return { rules: [{ id: CORS_RULE_ID, allowed: { methods: ['GET'], origins: [websiteOrigin] } }] };
}

const policySchema = v.object({
	rules: v.optional(
		v.array(
			v.object({
				id: v.optional(v.string()),
				allowed: v.object({
					methods: v.array(v.string()),
					origins: v.array(v.string()),
					headers: v.optional(v.array(v.string()))
				}),
				exposeHeaders: v.optional(v.array(v.string())),
				maxAgeSeconds: v.optional(v.number())
			})
		)
	)
});

type Policy = v.InferOutput<typeof policySchema>;

/** Whether `existing` allows exactly what `wanted` does. */
function matches(existing: Policy, wanted: DownloadCorsPolicy): boolean {
	const [rule, ...others] = existing.rules ?? [];
	const [ours] = wanted.rules;
	return (
		rule !== undefined &&
		others.length === 0 &&
		rule.id === ours.id &&
		rule.allowed.methods.join() === ours.allowed.methods.join() &&
		rule.allowed.origins.join() === ours.allowed.origins.join() &&
		(rule.allowed.headers ?? []).length === 0 &&
		(rule.exposeHeaders ?? []).length === 0
	);
}

/** The bucket's policy, or `undefined` when it has none (Cloudflare answers 404). */
async function currentPolicy(path: string, call: CloudflareCall): Promise<Policy | undefined> {
	try {
		return await call(path, policySchema);
	} catch (error) {
		if (error instanceof CloudflareApiError && error.status === 404) return undefined;
		throw error;
	}
}

/**
 * Makes sure the bucket `bucket` of the account `accountId` lets `websiteOrigin` read it, with
 * our policy alone.
 *
 * @throws {Error} When a step fails, naming the permission the token lacks when it is refused.
 */
export async function ensureDownloadCors(
	accountId: string,
	bucket: string,
	websiteOrigin: string,
	step: (message: string) => void,
	call: CloudflareCall = cloudflare
): Promise<void> {
	const path = `/accounts/${accountId}/r2/buckets/${bucket}/cors`;
	const wanted = downloadCorsPolicy(websiteOrigin);
	try {
		const existing = await currentPolicy(path, call);
		if (existing !== undefined && matches(existing, wanted)) {
			step(`CORS of ${bucket}: GET from ${websiteOrigin}`);
			return;
		}
		step(`Letting ${websiteOrigin} read the R2 bucket ${bucket} (CORS)`);
		await call(path, v.unknown(), { method: 'PUT', body: wanted });
	} catch (error) {
		if (error instanceof CloudflareApiError && (error.status === 401 || error.status === 403)) {
			throw new Error(
				`The Cloudflare API token may not set the bucket's CORS policy: it needs Account › Workers R2 Storage › Edit (see the README's setup).\n${error.message}`,
				{ cause: error }
			);
		}
		throw error;
	}
}
