/**
 * Tests of the Android update feed: the shared cases the plugin's Kotlin runs too, and the feed
 * the release recipe writes.
 * @module
 */

import { describe, expect, it } from 'vitest';
import cases from '../android-feed-cases.json' with { type: 'json' };
import { androidFeed, parseAndroidFeed } from './android-feed.ts';
import { parseVersion } from './version.ts';

/** The case's feed: the shared valid feed with the case's changes, less its removed fields. */
function caseFeed(testCase: (typeof cases.cases)[number]): Record<string, unknown> {
	const feed: Record<string, unknown> = {
		...cases.feed,
		...('changes' in testCase ? testCase.changes : {})
	};
	for (const field of 'remove' in testCase ? testCase.remove : [])
		Reflect.deleteProperty(feed, field);
	return feed;
}

describe('the shared cases', () => {
	it.each(cases.cases.map((testCase) => [testCase.name, testCase] as const))(
		'%s',
		(_name, testCase) => {
			const result = parseAndroidFeed(caseFeed(testCase), cases.base);
			const decision = !result.ok
				? 'invalid'
				: result.value.versionCode > testCase.installedVersionCode
					? 'update'
					: 'upToDate';
			expect(decision).toBe(testCase.expected);
		}
	);
});

describe('parseAndroidFeed', () => {
	it('names both versions of the format on a mismatch', () => {
		expect(parseAndroidFeed({ ...cases.feed, version: 1 }, cases.base)).toEqual({
			ok: false,
			error: 'Android feed version 1 is not supported: only version 0 is read'
		});
	});

	it('refuses what is not a feed', () => {
		expect(parseAndroidFeed('text', cases.base).ok).toBe(false);
		expect(parseAndroidFeed(null, cases.base).ok).toBe(false);
	});
});

describe('androidFeed', () => {
	it("writes the release's APK under the app path, with its version code", () => {
		const version = parseVersion('1.4.2');
		if (version === undefined) throw new Error('invalid version');
		expect(
			androidFeed(cases.base, version, {
				file: 'stargazing-1.4.2.apk',
				size: 12_500_000,
				sha256: 'a'.repeat(64)
			})
		).toEqual(cases.feed);
	});

	it('refuses a file that is not an APK', () => {
		const version = parseVersion('1.4.2');
		if (version === undefined) throw new Error('invalid version');
		expect(() =>
			androidFeed(cases.base, version, {
				file: '../stargazing.apk',
				size: 1,
				sha256: 'a'.repeat(64)
			})
		).toThrow(`url: not an APK of 1.4.2 in ${cases.base}`);
	});
});
