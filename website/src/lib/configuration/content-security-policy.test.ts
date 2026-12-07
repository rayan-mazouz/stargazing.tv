/**
 * Tests of the content security policy's directives and of the route announcer's style hash.
 * @module
 */

import { describe, expect, it } from 'vitest';
import {
	CONTENT_SECURITY_POLICY_DIRECTIVES,
	ROUTE_ANNOUNCER_STYLE_HASH
} from './content-security-policy.ts';

describe('CONTENT_SECURITY_POLICY_DIRECTIVES', () => {
	it('allows nothing from another origin, and no WebAssembly', () => {
		expect(CONTENT_SECURITY_POLICY_DIRECTIVES).toEqual({
			'default-src': ['none'],
			'script-src': ['self'],
			'style-src': ['self'],
			'style-src-attr': ['unsafe-hashes', 'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='],
			'connect-src': ['self'],
			'img-src': ['self'],
			'font-src': ['self'],
			'object-src': ['none'],
			'base-uri': ['none'],
			'form-action': ['none']
		});
	});
});

describe('ROUTE_ANNOUNCER_STYLE_HASH', () => {
	it('is the SHA-256 of the style attribute of SvelteKit 3.5.0 route announcer', async () => {
		const style =
			'position: absolute; left: 0; top: 0; clip: rect(0 0 0 0); clip-path: inset(50%); overflow: hidden; white-space: nowrap; width: 1px; height: 1px';
		const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(style));
		expect(ROUTE_ANNOUNCER_STYLE_HASH).toBe(`sha256-${Buffer.from(digest).toString('base64')}`);
	});
});
