/**
 * Checks every built page carries the content security policy, exactly as AGENTS.md specifies it
 * for the website (no external origin but the download bucket's, for reading, no
 * `'wasm-unsafe-eval'`), before any resource, and that
 * no page holds an inline `style` attribute, which the policy would block. Reads the production
 * build `just full` makes before running this suite.
 * @module
 */

import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const buildFolder = new URL('../build/', import.meta.url);

/** Every page of the build: the prerendered pages and the invite shell, by file name. */
const pages = readdirSync(buildFolder, { recursive: true, encoding: 'utf8' }).filter((file) =>
	file.endsWith('.html')
);

test('the build holds every page in both languages, and the invite shell', () => {
	expect(pages.toSorted()).toEqual([
		'404.html',
		'download.html',
		'fr.html',
		'fr/404.html',
		'fr/download.html',
		'index.html',
		'invite.html'
	]);
});

for (const file of pages) {
	test(`${file} carries the exact policy before every resource`, () => {
		const html = readFileSync(new URL(file, buildFolder), 'utf8');
		const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'));
		const policyAt = head.indexOf('http-equiv="content-security-policy"');
		expect(policyAt).toBeGreaterThan(0);
		for (const resource of ['<script', '<link', '<style']) {
			const firstAt = head.indexOf(resource);
			expect(firstAt === -1 || firstAt > policyAt).toBe(true);
		}

		const policies = [
			...html.matchAll(/<meta http-equiv="content-security-policy" content="([^"]*)">/g)
		].map((match) => match[1]);
		expect(policies).toHaveLength(1);
		const directives = (policies[0] ?? '').split('; ');
		const scriptSource = directives.find((directive) => directive.startsWith('script-src '));
		expect(scriptSource).toMatch(/^script-src 'self'( 'sha256-[A-Za-z0-9+/]{43}=')+$/);
		expect(directives.filter((directive) => directive !== scriptSource)).toEqual([
			"default-src 'none'",
			"connect-src 'self' https://download.stargazing.tv",
			"font-src 'self'",
			"img-src 'self'",
			"object-src 'none'",
			"style-src 'self'",
			"style-src-attr 'unsafe-hashes' 'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='",
			"base-uri 'none'",
			"form-action 'none'"
		]);

		expect(html).not.toMatch(/\sstyle="/);
	});
}
