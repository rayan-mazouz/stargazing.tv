/**
 * Tests of the names of qualities and audio tracks in the player's menus.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { playableVariant } from '#lib/streams/fixtures/streams.ts';
import { audioTrackLabels, qualityLabel } from './track-labels.ts';

describe('qualityLabel', () => {
	it('names a quality by its resolution, HDR, and its bitrate beside a twin', () => {
		const hdr = { ...playableVariant(2160), hdr: true };
		const high = { ...playableVariant(1080), bandwidth: 8_000_000 };
		const low = { ...playableVariant(1080), url: 'https://cdn.example.com/b.m3u8' };
		const all = [hdr, high, low, playableVariant(720)];
		expect(all.map((variant) => qualityLabel(variant, all))).toEqual([
			'2160p HDR',
			'1080p · 8.0 Mbit/s',
			'1080p · 5.4 Mbit/s',
			'720p'
		]);
		expect(qualityLabel(playableVariant(undefined), [])).toBe('Original');
	});

	it('names a letterboxed picture by the usual resolution nearest its nominal height', () => {
		const wide = { ...playableVariant(1080), nominalHeight: 1078 };
		const other = { ...playableVariant(1080), url: 'https://cdn.example.com/b.m3u8' };
		expect(qualityLabel(wide, [wide, other])).toBe('1080p · 5.4 Mbit/s');
	});
});

describe('audioTrackLabels', () => {
	it('names tracks by their language, numbering those of one language, never by their name', () => {
		const labels = audioTrackLabels([
			{ id: 0, name: 'ENGLISH 7.1', language: 'en' },
			{ id: 1, name: '[2.0 OPUS]', language: 'en' },
			{ id: 2, name: 'Français', language: 'fr' },
			{ id: 3, name: '(5.1)', language: undefined }
		]);
		expect([...labels]).toEqual([
			[0, 'English 1'],
			[1, 'English 2'],
			[2, 'French'],
			[3, 'Track 4']
		]);
	});
});
