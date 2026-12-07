/**
 * Tests of the content security policy's directives, for the production configuration and for
 * the local one.
 * @module
 */

import { describe, expect, it } from 'vitest';
import {
	contentSecurityPolicyDirectives,
	ROUTE_ANNOUNCER_STYLE_HASH,
	webSocketOrigin
} from './content-security-policy.ts';
import { parsePublicConfiguration } from './public-configuration.ts';

const production = parsePublicConfiguration({
	PUBLIC_WEBSITE_ORIGIN: 'https://stargazing.tv',
	PUBLIC_BACKEND_ORIGIN: 'https://api.stargazing.tv'
});

const local = parsePublicConfiguration({
	PUBLIC_WEBSITE_ORIGIN: 'http://localhost:5173',
	PUBLIC_BACKEND_ORIGIN: 'http://localhost:8787'
});

describe('contentSecurityPolicyDirectives', () => {
	it('allows exactly the production origins', () => {
		expect(contentSecurityPolicyDirectives(production)).toEqual({
			'default-src': ['none'],
			'script-src': ['self'],
			'style-src': ['self'],
			'style-src-attr': ['unsafe-hashes', 'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='],
			'connect-src': [
				'self',
				'https://api.themoviedb.org',
				'https://api.stargazing.tv',
				'wss://api.stargazing.tv'
			],
			'img-src': ['self', 'https://image.tmdb.org'],
			'font-src': ['self'],
			'object-src': ['none'],
			'base-uri': ['none'],
			'form-action': ['none']
		});
	});

	it('connects to the local backend over plain WebSocket', () => {
		expect(contentSecurityPolicyDirectives(local)['connect-src']).toEqual([
			'self',
			'https://api.themoviedb.org',
			'http://localhost:8787',
			'ws://localhost:8787'
		]);
	});
});

describe('webSocketOrigin', () => {
	it('maps https to wss and http to ws, keeping the port', () => {
		expect(webSocketOrigin(production.backendOrigin)).toBe('wss://api.stargazing.tv');
		expect(webSocketOrigin(local.backendOrigin)).toBe('ws://localhost:8787');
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
