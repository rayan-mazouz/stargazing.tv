/**
 * Checks the rules and the conformance cases themselves: every pattern compiles, the playback
 * headers the rules name are telescope's, and every case is well formed and named once.
 * @module
 */

import { readFileSync } from 'node:fs';
import { PLAYBACK_HEADERS } from '@stargazing/telescope';
import { describe, expect, it } from 'vitest';
import { CONFORMANCE_CASES } from './conformance.ts';
import { STREAM_PROXY_RULES, wholeMatch } from './rules.ts';

const PATTERNS = [
	STREAM_PROXY_RULES.url.characters,
	STREAM_PROXY_RULES.url.authority,
	STREAM_PROXY_RULES.url.scheme,
	STREAM_PROXY_RULES.host.label,
	STREAM_PROXY_RULES.host.lastLabel,
	STREAM_PROXY_RULES.range.pattern,
	STREAM_PROXY_RULES.contentType.mediaType,
	STREAM_PROXY_RULES.contentType.charset,
	...Object.values(STREAM_PROXY_RULES.passedHeaders)
];

describe('the rules', () => {
	it.each(PATTERNS)('compiles %s', (pattern) => {
		expect(wholeMatch(pattern)).toBeInstanceOf(RegExp);
	});

	it('match whole values only', () => {
		const label = wholeMatch(STREAM_PROXY_RULES.host.label);
		expect([label.test('cdn'), label.test('cdn.example'), label.test('-cdn')]).toStrictEqual([
			true,
			false,
			false
		]);
	});

	it("name telescope's playback header sets", () => {
		const path = new URL(`../../../${STREAM_PROXY_RULES.playbackHeaders}`, import.meta.url);
		const named: unknown = JSON.parse(readFileSync(path, 'utf8'));
		expect(named).toStrictEqual({ ...PLAYBACK_HEADERS });
	});

	it('read the range with its two bounds', () => {
		const match = wholeMatch(STREAM_PROXY_RULES.range.pattern).exec('bytes=5-9');
		expect(match?.slice(1)).toStrictEqual(['5', '9']);
	});
});

describe('the conformance cases', () => {
	it('are named once each', () => {
		const names = CONFORMANCE_CASES.map(({ name }) => name);
		expect(new Set(names).size).toBe(names.length);
	});

	it.each(CONFORMANCE_CASES)('$name: is well formed', ({ request, hosts, expect: outcome }) => {
		expect(request.url === undefined || request.query === undefined).toBe(true);
		expect(outcome.asked.length).toBeLessThanOrEqual(hosts.length);
		expect(hosts.length === 0 || outcome.asked.length > 0).toBe(true);
		expect(outcome.bodyFails && outcome.body !== undefined).toBe(false);
	});
});
