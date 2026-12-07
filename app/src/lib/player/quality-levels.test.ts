/**
 * Tests of the quality menu: the playable variants matched with hls.js's levels.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { playableVariant } from '#lib/streams/fixtures/streams.ts';
import { levelOf, qualityOptions } from './quality-levels.ts';

/** hls.js sorts its levels by bitrate, lowest first. */
const levels = [
	{ url: 'https://cdn.example.com/720.m3u8', bitrate: 3_600_000 },
	{ url: 'https://cdn.example.com/other-1080.m3u8', bitrate: 5_400_000 },
	{ url: 'https://cdn.example.com/2160.m3u8', bitrate: 10_800_000 }
];

describe('levelOf', () => {
	it('finds a variant’s level by URL, then by a bandwidth only one level has', () => {
		expect(levelOf(levels, playableVariant(2160))).toBe(2);
		expect(levelOf(levels, playableVariant(1080))).toBe(1);
		expect(levelOf(levels, playableVariant(480))).toBeUndefined();
		expect(levelOf(levels, playableVariant(undefined))).toBeUndefined();
		const twins = [...levels, { url: 'https://cdn.example.com/b.m3u8', bitrate: 5_400_000 }];
		expect(levelOf(twins, playableVariant(1080))).toBeUndefined();
	});
});

describe('qualityOptions', () => {
	it('lists the playable variants hls.js can play, best first', () => {
		const options = qualityOptions(levels, [
			playableVariant(2160),
			playableVariant(1080),
			playableVariant(480)
		]);
		expect(options.map(({ variant, level }) => [variant.height, level])).toEqual([
			[2160, 2],
			[1080, 1]
		]);
	});
});
