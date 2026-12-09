/**
 * Tests of the content security policy's directives, for the production download origin, and of
 * the route announcer's style hash.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import {
	contentSecurityPolicyDirectives,
	ROUTE_ANNOUNCER_STYLE_HASH
} from './content-security-policy.ts';
import { downloadOriginSchema } from './website-configuration.ts';

describe('contentSecurityPolicyDirectives', () => {
	it('allows no other origin than the download bucket, for reading only, and no WebAssembly', () => {
		const origin = v.parse(downloadOriginSchema, 'https://download.stargazing.tv');
		expect(contentSecurityPolicyDirectives(origin)).toEqual({
			'default-src': ['none'],
			'script-src': ['self'],
			'style-src': ['self'],
			'style-src-attr': ['unsafe-hashes', 'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='],
			'connect-src': ['self', 'https://download.stargazing.tv'],
			'img-src': ['self'],
			'font-src': ['self'],
			'object-src': ['none'],
			'base-uri': ['none'],
			'form-action': ['none']
		});
	});
});

describe('ROUTE_ANNOUNCER_STYLE_HASH', () => {
	it('is the SHA-256 of the style attribute of SvelteKit 3.4.1 route announcer', async () => {
		const style =
			'position: absolute; left: 0; top: 0; clip: rect(0 0 0 0); clip-path: inset(50%); overflow: hidden; white-space: nowrap; width: 1px; height: 1px';
		const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(style));
		expect(ROUTE_ANNOUNCER_STYLE_HASH).toBe(`sha256-${Buffer.from(digest).toString('base64')}`);
	});
});
