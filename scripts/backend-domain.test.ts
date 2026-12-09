/**
 * Tests of the backend's host: a custom domain of our Worker left on it is removed (another
 * Worker's stops the deploy), and our proxied placeholder record is created, kept or rewritten,
 * never anything else at that name, waiting for a removed custom domain's own record to go,
 * against a fake Cloudflare API.
 * @module
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureBackendDnsRecord, removeBackendCustomDomain } from './backend-domain.ts';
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

/** A fake API whose `path` answers `answers` in turn (the last one from then on). */
function answering(path: string, answers: readonly unknown[]): ReturnType<typeof fakeApi> {
	let reads = 0;
	return fakeApi((called, method) => {
		if (method !== 'GET') return { id: 'written' };
		if (called !== path) throw new CloudflareApiError(called, 404, [{ code: 7003, message: 'No' }]);
		const answer = answers[Math.min(reads, answers.length - 1)];
		reads++;
		return answer;
	});
}

/** A run that records its steps. */
function run(call: ReturnType<typeof fakeApi>['call'], dryRun = false) {
	const steps: string[] = [];
	return { steps, run: { step: (message: string) => steps.push(message), dryRun, call } };
}

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

describe('removeBackendCustomDomain', () => {
	it('removes nothing when the host is no custom domain', async () => {
		const { call, calls } = answering(DOMAINS, [
			[{ id: 'other', hostname: 'stargazing.tv', service: 'stargazing-backend' }]
		]);
		expect(await removeBackendCustomDomain(ACCOUNT, HOST, run(call).run)).toBe(false);
		expect(writes(calls)).toStrictEqual([]);
	});

	it("removes our Worker's custom domain on the host", async () => {
		const { call, calls } = answering(DOMAINS, [
			[{ id: 'domain-1', hostname: HOST, service: 'stargazing-backend', zone_name: 'x' }]
		]);
		expect(await removeBackendCustomDomain(ACCOUNT, HOST, run(call).run)).toBe(true);
		expect(writes(calls)).toStrictEqual([
			{ path: `/accounts/${ACCOUNT}/workers/domains/domain-1`, method: 'DELETE', body: undefined }
		]);
	});

	it('reports what it would remove, and removes nothing, on a dry run', async () => {
		const { call, calls } = answering(DOMAINS, [
			[{ id: 'domain-1', hostname: HOST, service: 'stargazing-backend' }]
		]);
		const { steps, run: dryRun } = run(call, true);
		expect(await removeBackendCustomDomain(ACCOUNT, HOST, dryRun)).toBe(true);
		expect(writes(calls)).toStrictEqual([]);
		expect(steps).toStrictEqual([
			'Removing the custom domain api.stargazing.tv (dry run: not written)'
		]);
	});

	it("stops, touching nothing, when the host is another Worker's custom domain", async () => {
		const { call, calls } = answering(DOMAINS, [
			[{ id: 'domain-1', hostname: HOST, service: 'someone-else' }]
		]);
		await expect(removeBackendCustomDomain(ACCOUNT, HOST, run(call).run)).rejects.toThrow(
			'custom domain of the Worker someone-else'
		);
		expect(writes(calls)).toStrictEqual([]);
	});

	it('names the permission the token lacks when it is refused', async () => {
		const { call } = fakeApi((path) => {
			throw new CloudflareApiError(path, 403, [{ code: 10000, message: 'Authentication error' }]);
		});
		await expect(removeBackendCustomDomain(ACCOUNT, HOST, run(call).run)).rejects.toThrow(
			'Account › Workers Scripts › Edit'
		);
	});
});

describe('ensureBackendDnsRecord', () => {
	it('adds our proxied placeholder record when the host has none', async () => {
		const { call, calls } = answering(RECORDS, [[]]);
		await ensureBackendDnsRecord(ZONE, HOST, run(call).run);
		expect(writes(calls)).toStrictEqual([
			{ path: `/zones/${ZONE}/dns_records`, method: 'POST', body: OUR_RECORD }
		]);
	});

	it('changes nothing when our record is as it should be', async () => {
		const { call, calls } = answering(RECORDS, [
			[{ ...OUR_RECORD, id: 'ours', ttl: 1, created_on: '2026-12-01T00:00:00Z' }]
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
		const { call, calls } = answering(RECORDS, [[{ ...OUR_RECORD, id: 'ours', ...change }]]);
		await ensureBackendDnsRecord(ZONE, HOST, run(call).run);
		expect(writes(calls)).toStrictEqual([
			{ path: `/zones/${ZONE}/dns_records/ours`, method: 'PATCH', body: OUR_RECORD }
		]);
	});

	it('stops, touching nothing, when the host has records of others', async () => {
		const { call, calls } = answering(RECORDS, [
			[{ id: 'theirs', type: 'CNAME', content: 'example.com', proxied: true, comment: null }]
		]);
		await expect(ensureBackendDnsRecord(ZONE, HOST, run(call).run)).rejects.toThrow(
			'api.stargazing.tv has other records (CNAME)'
		);
		expect(writes(calls)).toStrictEqual([]);
	});

	it("waits for a removed custom domain's own record to go, then adds ours", async () => {
		const domainRecord = { id: 'domain', type: 'AAAA', content: '100::', proxied: true };
		const { call, calls } = answering(RECORDS, [[domainRecord], [domainRecord], []]);
		const done = ensureBackendDnsRecord(ZONE, HOST, run(call).run, true);
		await vi.advanceTimersByTimeAsync(10_000);
		await done;
		expect(calls.filter((recorded) => recorded.path === RECORDS)).toHaveLength(3);
		expect(writes(calls)).toStrictEqual([
			{ path: `/zones/${ZONE}/dns_records`, method: 'POST', body: OUR_RECORD }
		]);
	});

	it('stops after a minute when that record stays', async () => {
		const domainRecord = { id: 'domain', type: 'AAAA', content: '100::', proxied: true };
		const { call, calls } = answering(RECORDS, [[domainRecord]]);
		const done = expect(ensureBackendDnsRecord(ZONE, HOST, run(call).run, true)).rejects.toThrow(
			'has other records (AAAA)'
		);
		await vi.advanceTimersByTimeAsync(60_000);
		await done;
		expect(calls.filter((recorded) => recorded.path === RECORDS)).toHaveLength(12);
		expect(writes(calls)).toStrictEqual([]);
	});

	it('reports what it would write, and writes nothing, on a dry run', async () => {
		const { call, calls } = answering(RECORDS, [[]]);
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
