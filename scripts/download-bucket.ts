/**
 * Makes sure the download bucket exists and is served at its custom domain, for `just deploy`:
 * the R2 bucket `stargazing-downloads`, public only through the host of `PUBLIC_DOWNLOAD_ORIGIN`
 * (`download.stargazing.tv`; its `r2.dev` address stays off, as R2 creates it), with its feeds
 * cached at the edge (`download-cache-rule.ts`) and readable by the website's download page
 * (`download-cors.ts`). Every step checks what exists first, so running it again changes
 * nothing. The release recipe and `just invite-code` fill the bucket; until they do, the
 * download page finds no invite pointer there and refuses every code.
 * @module
 */

import { setTimeout as sleep } from 'node:timers/promises';
import * as v from 'valibot';
import { CloudflareApiError, cloudflare } from './cloudflare-api.ts';
import { ensureFeedCacheRule } from './download-cache-rule.ts';
import { ensureDownloadCors } from './download-cors.ts';

/** The bucket that holds the latest release. */
export const BUCKET_NAME = 'stargazing-downloads';

/** The oldest TLS version the custom domain accepts. */
const MIN_TLS = '1.2';

/** Cloudflare's error codes: a bucket that doesn't exist, R2 not enabled on the account. */
const BUCKET_NOT_FOUND = 10006;
const R2_NOT_ENABLED = 10042;

/** How long a new custom domain may take to become active, and how often it is checked. */
const ACTIVATION_TIMEOUT_MS = 5 * 60_000;
const ACTIVATION_POLL_MS = 10_000;

const customDomainSchema = v.object({
	domain: v.string(),
	enabled: v.boolean(),
	minTLS: v.optional(v.string()),
	status: v.object({ ownership: v.string(), ssl: v.string() })
});

type CustomDomain = v.InferOutput<typeof customDomainSchema>;

/** Statuses a custom domain doesn't leave on its own. */
const FAILED_STATUSES = new Set(['deactivated', 'blocked', 'error']);

/**
 * Turns a refusal of the token into a message that names the permission it lacks, and R2 not
 * being enabled into the dashboard step that enables it.
 */
function explained(error: CloudflareApiError): Error {
	if (error.codes.includes(R2_NOT_ENABLED)) {
		return new Error(
			`R2 is not enabled on the Cloudflare account: enable it in the dashboard (see the README's setup), then deploy again.\n${error.message}`
		);
	}
	if (error.status === 401 || error.status === 403) {
		return new Error(
			`The Cloudflare API token may not manage R2: it needs Account › Workers R2 Storage › Edit, and Zone › DNS › Edit on the download domain's zone (see the README's setup).\n${error.message}`
		);
	}
	return error;
}

async function ensureBucket(accountId: string, step: (message: string) => void): Promise<void> {
	const bucketPath = `/accounts/${accountId}/r2/buckets/${BUCKET_NAME}`;
	try {
		await cloudflare(bucketPath, v.object({ name: v.string() }));
		step(`R2 bucket ${BUCKET_NAME}`);
		return;
	} catch (error) {
		if (!(error instanceof CloudflareApiError) || !error.codes.includes(BUCKET_NOT_FOUND))
			throw error;
	}
	step(`Creating the R2 bucket ${BUCKET_NAME}`);
	await cloudflare(`/accounts/${accountId}/r2/buckets`, v.object({ name: v.string() }), {
		method: 'POST',
		body: { name: BUCKET_NAME }
	});
}

/** The bucket's custom domain `host`, attached and enabled, as it is now. */
async function ensureCustomDomain(
	accountId: string,
	host: string,
	zone: string,
	step: (message: string) => void
): Promise<CustomDomain> {
	const domainsPath = `/accounts/${accountId}/r2/buckets/${BUCKET_NAME}/domains/custom`;
	const { domains } = await cloudflare(
		domainsPath,
		v.object({ domains: v.array(customDomainSchema) })
	);
	const existing = domains.find((domain) => domain.domain === host);
	if (existing === undefined) {
		step(`Attaching ${host} to the R2 bucket`);
		await cloudflare(domainsPath, v.object({ domain: v.string() }), {
			method: 'POST',
			body: { domain: host, zoneId: zone, enabled: true, minTLS: MIN_TLS }
		});
	} else if (!existing.enabled || existing.minTLS !== MIN_TLS) {
		step(`Enabling ${host} on the R2 bucket, with TLS ${MIN_TLS} or later`);
		await cloudflare(`${domainsPath}/${encodeURIComponent(host)}`, v.unknown(), {
			method: 'PUT',
			body: { enabled: true, minTLS: MIN_TLS }
		});
	} else {
		return existing;
	}
	return cloudflare(`${domainsPath}/${encodeURIComponent(host)}`, customDomainSchema);
}

/** Waits until `host` serves the bucket: its ownership and its certificate both active. */
async function waitUntilActive(
	accountId: string,
	initial: CustomDomain,
	step: (message: string) => void
): Promise<void> {
	const domainPath = `/accounts/${accountId}/r2/buckets/${BUCKET_NAME}/domains/custom/${encodeURIComponent(initial.domain)}`;
	const deadline = Date.now() + ACTIVATION_TIMEOUT_MS;
	let domain = initial;
	for (;;) {
		const { ownership, ssl } = domain.status;
		if (ownership === 'active' && ssl === 'active') {
			step(`Custom domain ${domain.domain}: active`);
			return;
		}
		if (FAILED_STATUSES.has(ownership) || FAILED_STATUSES.has(ssl) || Date.now() > deadline) {
			throw new Error(
				`The custom domain ${domain.domain} is not active (ownership ${ownership}, certificate ${ssl}); see R2 → ${BUCKET_NAME} → Settings in the dashboard`
			);
		}
		step(`Custom domain ${domain.domain}: ownership ${ownership}, certificate ${ssl}; waiting`);
		await sleep(ACTIVATION_POLL_MS);
		domain = await cloudflare(domainPath, customDomainSchema);
	}
}

/**
 * Makes sure the download bucket exists and serves `host` (in the zone `zone`), its feeds cached
 * at the edge, readable by the website at `websiteOrigin`, waiting until the domain is active.
 *
 * @throws {Error} When a step fails, naming what the token lacks when it is refused.
 */
export async function ensureDownloadBucket(
	accountId: string,
	host: string,
	zone: string,
	websiteOrigin: string,
	step: (message: string) => void
): Promise<void> {
	try {
		await ensureBucket(accountId, step);
		const domain = await ensureCustomDomain(accountId, host, zone, step);
		await waitUntilActive(accountId, domain, step);
	} catch (error) {
		if (error instanceof CloudflareApiError) throw explained(error);
		throw error;
	}
	await ensureFeedCacheRule(zone, host, step);
	await ensureDownloadCors(accountId, BUCKET_NAME, websiteOrigin, step);
}
