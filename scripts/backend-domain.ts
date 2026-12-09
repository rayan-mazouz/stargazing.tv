/**
 * The backend's host, for `just deploy`: the Worker runs only on its paths, through a zone route
 * (`api.stargazing.tv/v0/*` in `backend/wrangler.jsonc`), so a request to any other path of the
 * host never runs it and costs none of its daily free requests (docs/architecture/backend.md,
 * Environments and deploys). A route needs a proxied DNS record for its host, which Wrangler
 * doesn't create: ours is Cloudflare's placeholder for hosts without an origin (`AAAA 100::`), so
 * a request outside the route ends at Cloudflare with its own error page. The host must not be a
 * Workers custom domain, which would run the Worker on every path: one left from an earlier
 * deploy is removed (Wrangler leaves it). Only our record and our Worker's custom domain on the
 * host are ever changed; anything else there stops the deploy. A dry run reads and reports what it
 * would write, and writes nothing.
 * @module
 */

import * as v from 'valibot';
import { CloudflareApiError, type CloudflareCall } from './cloudflare-api.ts';

/** The backend Worker's name (`backend/wrangler.jsonc`). */
export const BACKEND_WORKER_NAME = 'stargazing-backend';

/** The comment that marks our DNS record among the zone's. */
export const BACKEND_DNS_COMMENT =
	'stargazing.tv: the backend Worker route (managed by just deploy)';

/** Cloudflare's placeholder address for a host without an origin. */
export const PLACEHOLDER_ADDRESS = '100::';

/**
 * How long a custom domain's own DNS record may linger once the domain is removed: the records
 * are read again every {@link RECORD_CHECK_INTERVAL_MS} until then.
 */
export const RECORD_CHECKS = 12;
export const RECORD_CHECK_INTERVAL_MS = 5000;

/** How a deploy runs: reporting each step, writing or not, through which API. */
export interface BackendHostRun {
	readonly step: (message: string) => void;
	readonly dryRun: boolean;
	readonly call: CloudflareCall;
}

const customDomainSchema = v.looseObject({
	id: v.string(),
	hostname: v.string(),
	service: v.string()
});

const dnsRecordSchema = v.looseObject({
	id: v.string(),
	type: v.string(),
	content: v.optional(v.string()),
	proxied: v.optional(v.boolean()),
	comment: v.optional(v.nullable(v.string()))
});

type DnsRecord = v.InferOutput<typeof dnsRecordSchema>;

/** Our record, as we write it. */
function wantedRecord(host: string) {
	return {
		type: 'AAAA',
		name: host,
		content: PLACEHOLDER_ADDRESS,
		proxied: true,
		ttl: 1,
		comment: BACKEND_DNS_COMMENT
	} as const;
}

/** Runs `write`, naming the permission the token lacks when it is refused. */
async function withPermission<Result>(
	permission: string,
	write: () => Promise<Result>
): Promise<Result> {
	try {
		return await write();
	} catch (error) {
		if (error instanceof CloudflareApiError && (error.status === 401 || error.status === 403)) {
			throw new Error(
				`The Cloudflare API token was refused: it needs ${permission} (see the README's setup).\n${error.message}`,
				{ cause: error }
			);
		}
		throw error;
	}
}

/**
 * Removes our Worker's custom domain on `host`, if there is one: whether one was (or, on a dry
 * run, would be) removed.
 *
 * @throws {Error} When another Worker's custom domain holds `host`, or a step fails.
 */
export async function removeBackendCustomDomain(
	account: string,
	host: string,
	{ step, dryRun, call }: BackendHostRun
): Promise<boolean> {
	return withPermission('Account › Workers Scripts › Edit', async () => {
		const domains = await call(
			`/accounts/${account}/workers/domains?hostname=${encodeURIComponent(host)}`,
			v.array(customDomainSchema)
		);
		const onHost = domains.filter((domain) => domain.hostname === host);
		const others = onHost.filter((domain) => domain.service !== BACKEND_WORKER_NAME);
		if (others.length > 0) {
			throw new Error(
				`${host} is a custom domain of the Worker ${others.map((domain) => domain.service).join(', ')}: remove it in the dashboard (Workers & Pages → the Worker → Settings → Domains & Routes), then deploy again`
			);
		}
		for (const domain of onHost) {
			if (dryRun) {
				step(`Removing the custom domain ${host} (dry run: not written)`);
				continue;
			}
			step(`Removing the custom domain ${host}: the backend runs on its route only`);
			await call(`/accounts/${account}/workers/domains/${domain.id}`, v.unknown(), {
				method: 'DELETE'
			});
		}
		return onHost.length > 0;
	});
}

const isOurs = (record: DnsRecord): boolean => record.comment === BACKEND_DNS_COMMENT;

/**
 * The records of `host`; when `domainRemoved`, read again until the removed custom domain's own
 * record is gone (at most {@link RECORD_CHECKS} times).
 */
async function recordsOf(
	zone: string,
	host: string,
	call: CloudflareCall,
	domainRemoved: boolean
): Promise<readonly DnsRecord[]> {
	const path = `/zones/${zone}/dns_records?name.exact=${encodeURIComponent(host)}`;
	let records = await call(path, v.array(dnsRecordSchema));
	for (let check = 1; domainRemoved && check < RECORD_CHECKS; check++) {
		if (records.every(isOurs)) break;
		await new Promise((resolve) => setTimeout(resolve, RECORD_CHECK_INTERVAL_MS));
		records = await call(path, v.array(dnsRecordSchema));
	}
	return records;
}

/**
 * Makes sure the zone `zone` has our proxied placeholder record for `host`, the route's host.
 * `domainRemoved`: a custom domain was just removed from `host`, whose own record may take a
 * moment to go.
 *
 * @throws {Error} When `host` has other records, or a step fails.
 */
export async function ensureBackendDnsRecord(
	zone: string,
	host: string,
	{ step, dryRun, call }: BackendHostRun,
	domainRemoved = false
): Promise<void> {
	await withPermission('Zone › DNS › Edit', async () => {
		const wanted = wantedRecord(host);
		const records = await recordsOf(zone, host, call, domainRemoved);
		const others = records.filter((record) => !isOurs(record));
		if (others.length > 0) {
			throw new Error(
				`DNS: ${host} has other records (${others.map((record) => record.type).join(', ')}); remove them in the dashboard (DNS → Records), then deploy again`
			);
		}
		const [ours, ...copies] = records;
		if (copies.length > 0) {
			throw new Error(
				`DNS: ${host} has ${String(records.length)} records of ours; delete all but one in the dashboard (DNS → Records), then deploy again`
			);
		}
		const change = (message: string): boolean => {
			step(dryRun ? `${message} (dry run: not written)` : message);
			return !dryRun;
		};
		if (ours === undefined) {
			if (!change(`DNS: adding ${host}, proxied, for the backend's route`)) return;
			await call(`/zones/${zone}/dns_records`, v.object({ id: v.string() }), {
				method: 'POST',
				body: wanted
			});
			return;
		}
		if (
			ours.type === wanted.type &&
			ours.content === wanted.content &&
			ours.proxied === wanted.proxied
		) {
			step(`DNS: ${host} is as it should be`);
			return;
		}
		if (!change(`DNS: updating ${host}, proxied, for the backend's route`)) return;
		await call(`/zones/${zone}/dns_records/${ours.id}`, v.object({ id: v.string() }), {
			method: 'PATCH',
			body: wanted
		});
	});
}
