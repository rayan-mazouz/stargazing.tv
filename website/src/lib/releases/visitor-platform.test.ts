/**
 * Tests of the visitor's platform guess, from Chromium's client hints and from real user agent
 * strings.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { detectPlatform } from './visitor-platform.ts';

const USER_AGENTS = {
	windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
	mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
	linux: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
	android:
		'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
	androidTv:
		'Mozilla/5.0 (Linux; Android 9; BRAVIA 4K VH2 Build/PTT1.190515.001.S104) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/106.0.0.0 Safari/537.36',
	iphone:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
	chromebook:
		'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
} as const;

describe('detectPlatform', () => {
	it.each([
		['Windows', 'windows'],
		['macOS', 'macos'],
		['Linux', 'linux'],
		['Android', 'android'],
		['Chrome OS', undefined]
	] as const)('reads the client hint %s', (platform, expected) => {
		expect(detectPlatform({ userAgentData: { platform }, userAgent: '', maxTouchPoints: 0 })).toBe(
			expected
		);
	});

	it.each([
		['Windows', USER_AGENTS.windows, 0, 'windows'],
		['a Mac', USER_AGENTS.mac, 0, 'macos'],
		['an iPad, which says it is a Mac', USER_AGENTS.mac, 5, undefined],
		['Linux', USER_AGENTS.linux, 0, 'linux'],
		['an Android phone, which says Linux too', USER_AGENTS.android, 5, 'android'],
		['an Android TV', USER_AGENTS.androidTv, 0, 'android'],
		['an iPhone', USER_AGENTS.iphone, 5, undefined],
		['a Chromebook', USER_AGENTS.chromebook, 0, undefined],
		['an unknown system', 'Mozilla/5.0 (PlayStation 5)', 0, undefined]
	] as const)('reads the user agent of %s', (_case, userAgent, maxTouchPoints, expected) => {
		expect(detectPlatform({ userAgent, maxTouchPoints })).toBe(expected);
	});

	it('falls back to the user agent when the client hint is empty or malformed', () => {
		const userAgent = USER_AGENTS.windows;
		expect(detectPlatform({ userAgentData: { platform: '' }, userAgent, maxTouchPoints: 0 })).toBe(
			'windows'
		);
		expect(detectPlatform({ userAgentData: { brands: [] }, userAgent, maxTouchPoints: 0 })).toBe(
			'windows'
		);
	});
});
