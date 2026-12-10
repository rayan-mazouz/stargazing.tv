/**
 * Tests of the backend's host: a Worker's custom domain on it stops the deploy, and our proxied
 * placeholder record is created, kept or rewritten, never anything else at that name, against a
 * fake Cloudflare API.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { checkBackendHostFree, ensureBackendDnsRecord } from './backend-domain.ts';
import { CloudflareApiError } from './cloudflare-api.ts';
import { fakeApi, writes } from './fake-cloudflare-api.ts';

const ACCOUNT = 'account-1';
const ZONE = 'zone-1';
const HOST = 'api.stargazing.tv';
const DOMAINS = `/accounts/${ACCOUNT}/workers/domains?hostname=api.stargazing.tv`;
const RECORDS = `/zones/${ZONE}/dns_records?name.exact=api.stargazing.tv`;

const OUR_RECORD = {
	type: 'AAAA',
	name: 'api.stargazing.tv',
	content: '100::',
	proxied: true,
	ttl: 1,
	comment: 'stargazing.tv: the backend Worker route (managed by just deploy)'
};

/** A fake API whose `path` answers `answer` (and whose writes succeed). */
function answering(path: string, answer: unknown): ReturnType<typeof fakeApi> {
	return fakeApi((called, method) => {
		if (method !== 'GET') return { id: 'written' };
		if (called !== path) throw new CloudflareApiError(called, 404, [{ code: 7003, message: 'No' }]);
		return answer;
	});
}

/** A run that records its steps. */
function run(call: ReturnType<typeof fakeApi>['call'], dryRun = false) {
	const steps: string[] = [];
	return { steps, run: { step: (message: string) => steps.push(message), dryRun, call } };
}

describe('checkBackendHostFree', () => {
	it('lets the deploy go on when no Worker has the host as its custom domain', async () => {
		const { call, calls } = answering(DOMAINS, [
			{ id: 'other', hostname: 'stargazing.tv', service: 'stargazing-backend' }
		]);
		await checkBackendHostFree(ACCOUNT, HOST, call);
		expect(writes(calls)).toStrictEqual([]);
	});

	it.each(['someone-else', 'stargazing-backend'])(
		'stops, touching nothing, when the host is a custom domain of the Worker %s',
		async (service) => {
			const { call, calls } = answering(DOMAINS, [{ id: 'domain-1', hostname: HOST, service }]);
			await expect(checkBackendHostFree(ACCOUNT, HOST, call)).rejects.toThrow(
				`custom domain of the Worker ${service}`
			);
			expect(writes(calls)).toStrictEqual([]);
		}
	);

	it('names the permission the token lacks when it is refused', async () => {
		const { call } = fakeApi((path) => {
			throw new CloudflareApiError(path, 403, [{ code: 10000, message: 'Authentication error' }]);
		});
		await expect(checkBackendHostFree(ACCOUNT, HOST, call)).rejects.toThrow(
			'Account › Workers Scripts › Edit'
		);
	});
});

describe('ensureBackendDnsRecord', () => {
	it('adds our proxied placeholder record when the host has none', async () => {
		const { call, calls } = answering(RECORDS, []);
		await ensureBackendDnsRecord(ZONE, HOST, run(call).run);
		expect(writes(calls)).toStrictEqual([
			{ path: `/zones/${ZONE}/dns_records`, method: 'POST', body: OUR_RECORD }
		]);
	});

	it('changes nothing when our record is as it should be', async () => {
		const { call, calls } = answering(RECORDS, [
			{ ...OUR_RECORD, id: 'ours', ttl: 1, created_on: '2026-12-01T00:00:00Z' }
		]);
		const { steps, run: deploy } = run(call);
		await ensureBackendDnsRecord(ZONE, HOST, deploy);
		expect(writes(calls)).toStrictEqual([]);
		expect(steps).toStrictEqual(['DNS: api.stargazing.tv is as it should be']);
	});

	it.each([
		['it is not proxied', { proxied: false }],
		['it points elsewhere', { content: '2001:db8::1' }],
		['its type changed', { type: 'A', content: '192.0.2.1' }]
	])('rewrites our record when %s', async (_case, change) => {
		const { call, calls } = answering(RECORDS, [{ ...OUR_RECORD, id: 'ours', ...change }]);
		await ensureBackendDnsRecord(ZONE, HOST, run(call).run);
		expect(writes(calls)).toStrictEqual([
			{ path: `/zones/${ZONE}/dns_records/ours`, method: 'PATCH', body: OUR_RECORD }
		]);
	});

	it('stops, touching nothing, when the host has records of others', async () => {
		const { call, calls } = answering(RECORDS, [
			{ id: 'theirs', type: 'CNAME', content: 'example.com', proxied: true, comment: null }
		]);
		await expect(ensureBackendDnsRecord(ZONE, HOST, run(call).run)).rejects.toThrow(
			'api.stargazing.tv has other records (CNAME)'
		);
		expect(writes(calls)).toStrictEqual([]);
	});

	it('reports what it would write, and writes nothing, on a dry run', async () => {
		const { call, calls } = answering(RECORDS, []);
		const { steps, run: dryRun } = run(call, true);
		await ensureBackendDnsRecord(ZONE, HOST, dryRun);
		expect(writes(calls)).toStrictEqual([]);
		expect(steps).toStrictEqual([
			"DNS: adding api.stargazing.tv, proxied, for the backend's route (dry run: not written)"
		]);
	});

	it('names the permission the token lacks when it is refused', async () => {
		const { call } = fakeApi((path) => {
			throw new CloudflareApiError(path, 403, [{ code: 10000, message: 'Authentication error' }]);
		});
		await expect(ensureBackendDnsRecord(ZONE, HOST, run(call).run)).rejects.toThrow(
			'Zone › DNS › Edit'
		);
	});
});
