/**
 * Tests of the decoding rules, against a fake device.
 * @module
 */

import type { Variant } from '@stargazing/telescope';
import { describe, expect, it } from 'vitest';
import { codecsOf, decodes, type MediaSupport } from './decoding.ts';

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

/**
 * A device that decodes H.264 and AAC, and HEVC up to 1080p (its media capabilities refuse a
 * larger HEVC picture, though the codec string passes).
 */
const device: MediaSupport = {
	isTypeSupported: (type) =>
		['avc1', 'hvc1', 'mp4a'].some((codec) => type.includes(`codecs="${codec}.`)),
	decodingInfo: (configuration) => {
		const hevc = configuration.video?.contentType.includes('hvc1') ?? false;
		const large = (configuration.video?.height ?? 0) > 1080;
		return Promise.resolve({ supported: !(hevc && large) });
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

describe('decodes', () => {
	it('checks every codec, then the picture', async () => {
		expect(await decodes(variant('avc1.640028,mp4a.40.2'), device)).toBe(true);
		expect(await decodes(variant(undefined), device)).toBe(true);
		expect(await decodes(variant('hvc1.2.4.L153.B0,mp4a.40.2'), device)).toBe(true);
		const hevc4k = variant('hvc1.2.4.L153.B0,mp4a.40.2', { width: 3840, height: 2160, hdr: true });
		expect(await decodes(hevc4k, device)).toBe(false);
		expect(await decodes(variant('av01.0.08M.08,mp4a.40.2'), device)).toBe(false);
		expect(await decodes(variant('avc1.640028,ec-3'), device)).toBe(false);
	});

	it('asks mediaCapabilities with the variant’s picture, and HDR as HDR10', async () => {
		const asked: MediaDecodingConfiguration[] = [];
		const support: MediaSupport = {
			isTypeSupported: () => true,
			decodingInfo: (configuration) => {
				asked.push(configuration);
				return Promise.resolve({ supported: false });
			}
		};
		const hdr = variant('hvc1.2.4.L153.B0,mp4a.40.2', {
			width: 3840,
			height: 2160,
			bandwidth: 20_000_000,
			frameRate: 23.976,
			hdr: true
		});
		expect(await decodes(hdr, support)).toBe(false);
		expect(asked).toEqual([
			{
				type: 'media-source',
				video: {
					contentType: 'video/mp4; codecs="hvc1.2.4.L153.B0"',
					width: 3840,
					height: 2160,
					bitrate: 20_000_000,
					framerate: 23.976,
					transferFunction: 'pq',
					colorGamut: 'rec2020',
					hdrMetadataType: 'smpteSt2086'
				}
			}
		]);
	});

	it('assumes 1080p at 60 frames per second when neither the playlist nor the media says', async () => {
		const asked: MediaDecodingConfiguration[] = [];
		const support: MediaSupport = {
			isTypeSupported: () => true,
			decodingInfo: (configuration) => {
				asked.push(configuration);
				return Promise.resolve({ supported: true });
			}
		};
		const unknown = variant(undefined, {
			width: undefined,
			height: undefined,
			bandwidth: undefined,
			frameRate: undefined
		});
		expect(await decodes(unknown, support)).toBe(true);
		expect(asked[0]?.video).toEqual({
			contentType: 'video/mp4; codecs="avc1.640028"',
			width: 1920,
			height: 1080,
			bitrate: 5_000_000,
			framerate: 60
		});
	});

	it('falls back on isTypeSupported when mediaCapabilities is missing or refuses', async () => {
		const missing: MediaSupport = { isTypeSupported: () => true, decodingInfo: undefined };
		expect(await decodes(variant('avc1.640028'), missing)).toBe(true);
		const refusing: MediaSupport = {
			isTypeSupported: () => true,
			decodingInfo: () => Promise.reject(new TypeError('bad configuration'))
		};
		expect(await decodes(variant('avc1.640028'), refusing)).toBe(true);
	});
});
