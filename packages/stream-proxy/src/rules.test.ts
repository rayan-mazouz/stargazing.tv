/**
 * Checks the rules and the conformance cases themselves: every pattern compiles, the playback
 * headers the rules name are telescope's, the one POST names a URL and a set the rules accept,
 * and every case is well formed and named once.
 * @module
 */

import { readFileSync } from 'node:fs';
import { PLAYBACK_HEADERS } from '@stargazing/telescope';
import { describe, expect, it } from 'vitest';
import { CONFORMANCE_CASES } from './conformance.ts';
import { STREAM_PROXY_RULES, wholeMatch } from './rules.ts';
import { isAllowedStreamUrl } from './stream-url.ts';

const PATTERNS = [
	STREAM_PROXY_RULES.url.characters,
	STREAM_PROXY_RULES.url.authority,
	STREAM_PROXY_RULES.url.scheme,
	STREAM_PROXY_RULES.host.label,
	STREAM_PROXY_RULES.host.lastLabel,
	STREAM_PROXY_RULES.range.pattern,
	STREAM_PROXY_RULES.contentType.mediaType,
	STREAM_PROXY_RULES.contentType.charset,
	STREAM_PROXY_RULES.post.body,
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

	it("allow one POST, of a URL the URL rules accept, with one of telescope's header sets", () => {
		const { post } = STREAM_PROXY_RULES;
		expect(post.method).not.toBe(STREAM_PROXY_RULES.method);
		expect(isAllowedStreamUrl(post.url)).toBe(true);
		expect(Object.keys(PLAYBACK_HEADERS)).toContain(post.headerSet);
		expect(wholeMatch(STREAM_PROXY_RULES.contentType.mediaType).test(post.contentType)).toBe(true);
	});

	it("match the POST's body: one token, nothing else", () => {
		const body = wholeMatch(STREAM_PROXY_RULES.post.body);
		const token = `eyJ${'a'.repeat(2045)}`;
		expect(body.test(`{"t":"${token}"}`)).toBe(true);
		expect(body.test(`{"t":"${token}a"}`)).toBe(false);
		expect(body.test('{"t":"a.b-c_d~e+f/g="}')).toBe(true);
		expect(body.test('{"t":"a"} ')).toBe(false);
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
		const posted = request.method === STREAM_PROXY_RULES.post.method;
		expect(posted && request.url === undefined).toBe(false);
		expect(!posted && request.body !== undefined).toBe(false);
	});
});
