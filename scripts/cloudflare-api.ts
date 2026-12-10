/**
 * A minimal client of Cloudflare's REST API for the deploy scripts: authenticated requests with
 * the API token from the environment, responses validated by schema. The token is read from
 * `CLOUDFLARE_API_TOKEN` and never printed.
 * @module
 */

import * as v from 'valibot';

const API_BASE = 'https://api.cloudflare.com/client/v4';

const envelopeSchema = v.object({
	success: v.boolean(),
	// Some endpoints (the Workers custom domains among them) send `null` when nothing failed.
	errors: v.nullish(v.array(v.object({ code: v.number(), message: v.string() })), () => []),
	result: v.unknown()
});

/** A failed API call: the HTTP status and Cloudflare's error codes and messages. */
export class CloudflareApiError extends Error {
	readonly status: number;
	readonly codes: readonly number[];

	constructor(path: string, status: number, errors: readonly { code: number; message: string }[]) {
		super(
			`Cloudflare API ${path} failed (${String(status)}): ${errors.map((error) => `${String(error.code)} ${error.message}`).join('; ')}`
		);
		this.name = 'CloudflareApiError';
		this.status = status;
		this.codes = errors.map((error) => error.code);
	}
}

/** A variable the deploy needs from the environment (a CI secret or variable). */
export function requiredEnvironment(name: string): string {
	const value = process.env[name];
	if (value === undefined || value === '') throw new Error(`${name} is not set`);
	return value;
}

/** What a call sends besides its path: the method (`GET` by default) and a JSON body. */
export interface CloudflareRequest {
	readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH';
	readonly body?: unknown;
}

/** The signature of {@link cloudflare}, so a script's tests can hand it a fake API. */
export type CloudflareCall = <Schema extends v.GenericSchema>(
	path: string,
	schema: Schema,
	init?: CloudflareRequest
) => Promise<v.InferOutput<Schema>>;

/**
 * Calls the API and validates the result with `schema`.
 *
 * @throws {CloudflareApiError} When Cloudflare reports a failure.
 */
export async function cloudflare<Schema extends v.GenericSchema>(
	path: string,
	schema: Schema,
	init: CloudflareRequest = {}
): Promise<v.InferOutput<Schema>> {
	const response = await fetch(`${API_BASE}${path}`, {
		method: init.method ?? 'GET',
		headers: {
			Authorization: `Bearer ${requiredEnvironment('CLOUDFLARE_API_TOKEN')}`,
			'Content-Type': 'application/json'
		},
		...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
		signal: AbortSignal.timeout(30_000)
	});
	const envelope = v.parse(envelopeSchema, await response.json());
	if (!response.ok || !envelope.success) {
		throw new CloudflareApiError(path, response.status, envelope.errors);
	}
	return v.parse(schema, envelope.result);
}

/**
 * The id of the zone that holds `host`: the zone named `host`, or else the closest parent domain
 * that is a zone of the account.
 *
 * @throws {Error} When no zone of the account holds `host`.
 */
export async function zoneId(host: string): Promise<string> {
	const labels = host.split('.');
	for (let index = 0; index < labels.length - 1; index++) {
		const name = labels.slice(index).join('.');
		const zones = await cloudflare(
			`/zones?name=${encodeURIComponent(name)}`,
			v.array(v.object({ id: v.string(), name: v.string() }))
		);
		const zone = zones.find((candidate) => candidate.name === name);
		if (zone !== undefined) return zone.id;
	}
	throw new Error(`No zone of this Cloudflare account holds ${host}`);
}
