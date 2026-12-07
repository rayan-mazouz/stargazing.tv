/**
 * Tests of the decoding rules, against a fake device.
 * @module
 */

import type { Variant } from '@stargazing/telescope';
import { describe, expect, it } from 'vitest';
import { codecsOf, decodabilityOf, type MediaSupport } from './decoding.ts';

/** A variant of `codecs`, 1080p unless told otherwise. */
function variant(codecs: string | undefined, overrides: Partial<Variant> = {}): Variant {
	return {
		url: 'https://cdn.example.com/1080p.m3u8',
		width: 1920,
		height: 1080,
		bandwidth: 6_000_000,
		codecs,
		hdr: false,
		frameRate: 24,
		audioGroup: undefined,
		...overrides
	};
}

/** A device that decodes H.264 and AAC, HEVC only in software (supported, not smooth). */
const device: MediaSupport = {
	isTypeSupported: (type) =>
		['avc1', 'hvc1', 'mp4a'].some((codec) => type.includes(`codecs="${codec}.`)),
	decodingInfo: (configuration) => {
		const hevc = configuration.video?.contentType.includes('hvc1') ?? false;
		const large = (configuration.video?.height ?? 0) > 1080;
		return Promise.resolve({ supported: true, smooth: !(hevc && large) });
	}
};

describe('codecsOf', () => {
	it('splits the declared codecs, and assumes H.264 and AAC when none are', () => {
		expect(codecsOf({ codecs: 'hvc1.2.4.L153.B0, mp4a.40.2' })).toEqual([
			'hvc1.2.4.L153.B0',
			'mp4a.40.2'
		]);
		expect(codecsOf({ codecs: undefined })).toEqual(['avc1.640028', 'mp4a.40.2']);
		expect(codecsOf({ codecs: ' ' })).toEqual(['avc1.640028', 'mp4a.40.2']);
	});
});

describe('decodabilityOf', () => {
	it('tells smooth, supported and unsupported variants apart', async () => {
		expect(await decodabilityOf(variant('avc1.640028,mp4a.40.2'), device)).toBe('smooth');
		expect(await decodabilityOf(variant(undefined), device)).toBe('smooth');
		const hevc4k = variant('hvc1.2.4.L153.B0,mp4a.40.2', { width: 3840, height: 2160, hdr: true });
		expect(await decodabilityOf(hevc4k, device)).toBe('supported');
		expect(await decodabilityOf(variant('av01.0.08M.08,mp4a.40.2'), device)).toBe('unsupported');
		expect(await decodabilityOf(variant('avc1.640028,ec-3'), device)).toBe('unsupported');
	});

	it('asks mediaCapabilities with the variant’s picture, and HDR as PQ', async () => {
		const asked: MediaDecodingConfiguration[] = [];
		const support: MediaSupport = {
			isTypeSupported: () => true,
			decodingInfo: (configuration) => {
				asked.push(configuration);
				return Promise.resolve({ supported: false, smooth: false });
			}
		};
		const hdr = variant('hvc1.2.4.L153.B0,mp4a.40.2', {
			width: 3840,
			height: 2160,
			bandwidth: 20_000_000,
			frameRate: 23.976,
			hdr: true
		});
		expect(await decodabilityOf(hdr, support)).toBe('unsupported');
		expect(asked).toEqual([
			{
				type: 'media-source',
				video: {
					contentType: 'video/mp4; codecs="hvc1.2.4.L153.B0"',
					width: 3840,
					height: 2160,
					bitrate: 20_000_000,
					framerate: 23.976,
					transferFunction: 'pq'
				}
			}
		]);
	});

	it('falls back on isTypeSupported when mediaCapabilities is missing or refuses', async () => {
		const missing: MediaSupport = { isTypeSupported: () => true, decodingInfo: undefined };
		expect(await decodabilityOf(variant('avc1.640028'), missing)).toBe('smooth');
		const refusing: MediaSupport = {
			isTypeSupported: () => true,
			decodingInfo: () => Promise.reject(new TypeError('bad configuration'))
		};
		expect(await decodabilityOf(variant('avc1.640028'), refusing)).toBe('supported');
	});
});
