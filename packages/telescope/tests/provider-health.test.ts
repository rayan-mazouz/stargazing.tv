/**
 * Tests of `judgeProviders`, the live check's verdict on the providers: what fails Daily
 * maintenance (verified providers broken or gone, unverified ones serving, new ones) and what
 * only warns.
 * @module
 */
import { describe, expect, it } from 'vitest';
import type { FailureStatus, ProviderReport, Stream } from '../src/index.ts';
import { judgeProviders } from '../scripts/provider-health.ts';

const LISTED = ['Light', 'Nebula', 'Sirius', 'Polaris', 'Altair'];

/** An `available` report; the stream's details don't matter to the verdict. */
function available(provider: string): ProviderReport {
	const stream: Stream = {
		provider,
		url: 'https://host/master.m3u8',
		progressiveMp4: undefined,
		headerSet: 'cinejoy',
		variants: [],
		probedVariantUrl: undefined,
		audioRenditions: [],
		duration: 3600,
		container: 'mpegTs',
		segmentsWrappedInPng: false,
		encryption: undefined,
		byteRangeSegments: false,
		captions: [],
		thumbnailsUrl: undefined,
		thumbnails: [],
		chaptersUrl: undefined,
		audio: undefined,
		language: undefined,
		muxedAudio: [],
		skipTimes: undefined
	};
	return { provider, status: 'available', stream };
}

/** A failed report. */
function failed(provider: string, status: FailureStatus, reason = 'reason'): ProviderReport {
	return { provider, status, reason };
}

/** Today's usual answers: the verified providers serve, Sirius and Altair fail. */
const HEALTHY: readonly ProviderReport[] = [
	available('Light'),
	available('Nebula'),
	available('Polaris'),
	failed('Sirius', 'failed', 'stream API: HTTP 500'),
	failed('Altair', 'failed', 'stream API: HTTP 500')
];

describe('judgeProviders', () => {
	it('finds nothing wrong when the verified providers serve and Sirius fails', () => {
		expect(judgeProviders(LISTED, HEALTHY)).toStrictEqual({ errors: [], warnings: [] });
	});

	it('fails on a verified provider that is outdated, blocked, or takes a title for a placeholder', () => {
		const reports = [
			...HEALTHY,
			failed('Light', 'outdated', 'stream API reply did not decrypt'),
			failed('Nebula', 'blocked', 'host refused it (HTTP 403)'),
			failed('Polaris', 'unreleased', 'the stream is a 60 s placeholder, not the title')
		];
		expect(judgeProviders(LISTED, reports)).toStrictEqual({
			errors: [
				'Light is outdated: stream API reply did not decrypt',
				'Nebula is blocked: host refused it (HTTP 403)',
				'Polaris takes a reference title for a placeholder: the stream is a 60 s placeholder, not the title'
			],
			warnings: []
		});
	});

	it('fails on a verified provider without any reference title, and only warns on its outages', () => {
		const reports = [
			available('Light'),
			available('Nebula'),
			failed('Polaris', 'failed', 'no answer within 8 s'),
			failed('Polaris', 'notFound', 'Not Found'),
			failed('Light', 'failed', 'stream API: HTTP 502')
		];
		expect(judgeProviders(LISTED, reports)).toStrictEqual({
			errors: ['Polaris has none of the reference titles'],
			warnings: ['Light failed: stream API: HTTP 502', 'Polaris failed: no answer within 8 s']
		});
	});

	it('fails when a verified provider is no longer listed', () => {
		const reports = HEALTHY.filter((report) => report.provider !== 'Nebula');
		expect(judgeProviders(['Light', 'Sirius', 'Polaris', 'Altair'], reports)).toStrictEqual({
			errors: ['Nebula is no longer listed by the site'],
			warnings: []
		});
	});

	it('fails when a provider outside the verified list serves a reference title', () => {
		const reports = [...HEALTHY, available('Sirius')];
		expect(judgeProviders(LISTED, reports).errors).toStrictEqual([
			"Sirius serves the reference titles but isn't verified: check its streams, then add it to VERIFIED_PROVIDERS"
		]);
	});

	it('fails when the site lists a new provider, serving or not', () => {
		const quiet = judgeProviders(
			[...LISTED, 'Antares'],
			[...HEALTHY, failed('Antares', 'notFound')]
		);
		expect(quiet.errors).toStrictEqual([
			'New provider "Antares": check it, then add it to VERIFIED_PROVIDERS or KNOWN_UNVERIFIED_PROVIDERS'
		]);
		const serving = judgeProviders([...LISTED, 'Antares'], [...HEALTHY, available('Antares')]);
		expect(serving.errors).toStrictEqual([
			"Antares serves the reference titles but isn't verified: check its streams, then add it to VERIFIED_PROVIDERS"
		]);
	});

	it("judges telescope's own providers as verified ones the site never lists", () => {
		const healthy = judgeProviders(LISTED, [...HEALTHY, available('Vega'), available('Vega Dub')]);
		expect(healthy).toStrictEqual({ errors: [], warnings: [] });
		const broken = judgeProviders(LISTED, [
			...HEALTHY,
			failed('Vega', 'outdated', 'MegaPlay sources did not decrypt'),
			failed('Vega Dub', 'notFound')
		]);
		expect(broken.errors).toStrictEqual([
			'Vega is outdated: MegaPlay sources did not decrypt',
			'Vega has none of the reference titles',
			'Vega Dub has none of the reference titles'
		]);
	});

	it("fails when the site lists a provider named like one of telescope's own", () => {
		const clash = judgeProviders([...LISTED, 'Vega'], [...HEALTHY, available('Vega')]);
		expect(clash.errors).toStrictEqual([
			'The site lists a provider named "Vega", like one of telescope\'s own: rename telescope\'s'
		]);
	});

	it('only warns when an unverified provider turns outdated or blocked, or a known one leaves the list', () => {
		const changed = judgeProviders(LISTED, [
			...HEALTHY,
			failed('Sirius', 'outdated', 'unknown reply')
		]);
		expect(changed).toStrictEqual({
			errors: [],
			warnings: ['Sirius (not verified) is outdated: unknown reply']
		});
		const gone = judgeProviders(
			['Light', 'Nebula', 'Polaris', 'Altair'],
			HEALTHY.filter((report) => report.provider !== 'Sirius')
		);
		expect(gone).toStrictEqual({
			errors: [],
			warnings: [
				'Sirius is no longer listed by the site: remove it from KNOWN_UNVERIFIED_PROVIDERS'
			]
		});
	});
});
