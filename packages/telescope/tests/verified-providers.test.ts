/**
 * Tests of the verified providers: the list, the filter over the site's providers, and that a
 * lookup never asks a provider outside the list (Sirius, or one the site starts listing).
 * @module
 */
import { describe, expect, it, vi } from 'vitest';
import { findStreams, VERIFIED_PROVIDERS, type ProviderReport } from '../src/index.ts';
import type { Provider } from '../src/stream-api.ts';
import { verifiedProviders } from '../src/verified-providers.ts';
import { fixtureJson } from './helpers.ts';

/** The site's recorded provider list (Light, Nebula, Sirius, Polaris), with a new provider, Vega. */
const SERVERS = {
	servers: [
		...readServers(),
		{ name: 'Vega', status: 'ok', language: 'https://flagsapi.com/US/flat/64.png', '4k': true }
	]
};

/** The entries of the recorded `servers.json`. */
function readServers(): unknown[] {
	const servers: unknown = fixtureJson('servers.json');
	if (typeof servers !== 'object' || servers === null || !('servers' in servers)) {
		return expect.unreachable('servers.json has no servers');
	}
	return Array.isArray(servers.servers) ? servers.servers : expect.unreachable('not an array');
}

/** A provider the site lists as working. */
function provider(name: string): Provider {
	return { name, supports4k: false, siteStatus: 'ok', audio: undefined, versionOf: undefined };
}

/**
 * Stubs the stream API: the provider list answers `servers`, and every `POST /g` answers 500, so
 * each provider asked reports `failed`. Returns the number of providers asked so far.
 */
function stubStreamApi(servers: unknown): () => number {
	let asked = 0;
	vi.stubGlobal('fetch', (url: string) => {
		if (url === 'https://api2.wing.st/servers') return Promise.resolve(Response.json(servers));
		if (url === 'https://api2.wing.st/g') {
			asked++;
			return Promise.resolve(new Response('Internal Server Error', { status: 500 }));
		}
		return expect.unreachable(`unexpected request to ${url}`);
	});
	return () => asked;
}

describe('VERIFIED_PROVIDERS', () => {
	it('names Light, Nebula and Polaris', () => {
		expect(VERIFIED_PROVIDERS).toStrictEqual(['Light', 'Nebula', 'Polaris']);
	});
});

describe('verifiedProviders', () => {
	it("keeps the verified providers the site lists, in the site's order", () => {
		const listed = ['Polaris', 'Sirius', 'Vega', 'Light'].map(provider);
		expect(verifiedProviders(listed).map(({ name }) => name)).toStrictEqual(['Polaris', 'Light']);
	});

	it('matches names exactly', () => {
		expect(verifiedProviders(['light', 'Light2', 'Nebula '].map(provider))).toStrictEqual([]);
	});
});

describe('findStreams', () => {
	it('asks only the verified providers, never Sirius or a new one', async () => {
		const asked = stubStreamApi(SERVERS);
		const lookup = await findStreams({ kind: 'movie', tmdbId: 27205 });
		if (!lookup.ok) expect.unreachable(lookup.error.message);
		expect(lookup.value.providers.map(({ name }) => name)).toStrictEqual([
			'Light',
			'Nebula',
			'Polaris'
		]);
		const reports: ProviderReport[] = [];
		for await (const report of lookup.value) reports.push(report);
		expect(reports.map(({ provider: name }) => name).sort()).toStrictEqual([
			'Light',
			'Nebula',
			'Polaris'
		]);
		expect(asked()).toBe(3);
	});

	it('fails when the site lists none of the verified providers', async () => {
		const asked = stubStreamApi({ servers: [{ name: 'Sirius', status: 'ok', '4k': true }] });
		expect(await findStreams({ kind: 'movie', tmdbId: 27205 })).toStrictEqual({
			ok: false,
			error: {
				kind: 'invalidResponse',
				message: 'provider list names none of the verified providers'
			}
		});
		expect(asked()).toBe(0);
	});
});
