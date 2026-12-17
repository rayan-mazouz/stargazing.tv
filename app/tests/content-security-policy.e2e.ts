/**
 * Checks the built `index.html` carries the content security policy, exactly as AGENTS.md
 * specifies it for production. The build must be a production build (`just full` makes one
 * before running this suite).
 * @module
 */

import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('the policy comes before every resource in the built index.html', () => {
	const html = readFileSync(new URL('../build/index.html', import.meta.url), 'utf8');
	const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'));
	const policyAt = head.indexOf('http-equiv="content-security-policy"');
	expect(policyAt).toBeGreaterThan(0);
	for (const resource of ['<script', '<link', '<style']) {
		const firstAt = head.indexOf(resource);
		expect(firstAt === -1 || firstAt > policyAt).toBe(true);
	}
});

test('the built index.html carries the exact production policy', () => {
	const html = readFileSync(new URL('../build/index.html', import.meta.url), 'utf8');
	const policies = [
		...html.matchAll(/<meta http-equiv="content-security-policy" content="([^"]*)">/g)
	].map((match) => match[1]);
	expect(policies).toHaveLength(1);

	const directives = (policies[0] ?? '').split('; ');
	const scriptSource = directives.find((directive) => directive.startsWith('script-src '));
	expect(scriptSource).toMatch(
		/^script-src 'self' 'wasm-unsafe-eval'( 'sha256-[A-Za-z0-9+/]{43}=')+$/
	);

	expect(directives.filter((directive) => directive !== scriptSource)).toEqual([
		"default-src 'none'",
		'frame-src https://www.youtube-nocookie.com',
		"worker-src 'self'",
		"connect-src 'self' https://api.themoviedb.org https://api2.wing.st https://subs2.wing.st https://api.theintrodb.org https://api.hlowb.com https://api.fstcy.com https://api.stargazing.tv wss://api.stargazing.tv",
		"font-src 'self'",
		"img-src 'self' https://image.tmdb.org",
		"media-src 'self' blob:",
		"object-src 'none'",
		"style-src 'self'",
		"style-src-attr 'unsafe-hashes' 'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='",
		"base-uri 'none'",
		"form-action 'none'"
	]);
});
