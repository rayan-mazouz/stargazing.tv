/**
 * Tests of reading the built page's policy and turning it into the header's.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { headerPolicy, policyFromIndexHtml } from './content-security-policy.ts';

const POLICY = "default-src 'none'; script-src 'self' 'sha256-abc='; object-src 'none'";

describe('policyFromIndexHtml', () => {
	it('reads the policy of the meta tag', () => {
		const html = `<head><meta charset="utf-8"><meta http-equiv="content-security-policy" content="${POLICY}"></head>`;
		expect(policyFromIndexHtml(html)).toBe(POLICY);
	});

	it('decodes the entities of the attribute', () => {
		const html = `<meta http-equiv="content-security-policy" content="default-src &#39;none&#39;; img-src a&amp;b">`;
		expect(policyFromIndexHtml(html)).toBe("default-src 'none'; img-src a&b");
	});

	it('refuses a page without a policy, with two, or with one lacking default-src', () => {
		const tag = (policy: string): string =>
			`<meta http-equiv="content-security-policy" content="${policy}">`;
		expect(policyFromIndexHtml('<head></head>')).toBeUndefined();
		expect(policyFromIndexHtml(tag(POLICY) + tag(POLICY))).toBeUndefined();
		expect(policyFromIndexHtml(tag("script-src 'self'"))).toBeUndefined();
	});
});

describe('headerPolicy', () => {
	it("adds frame-ancestors 'none'", () => {
		expect(headerPolicy(POLICY)).toBe(`${POLICY}; frame-ancestors 'none'`);
	});
});
