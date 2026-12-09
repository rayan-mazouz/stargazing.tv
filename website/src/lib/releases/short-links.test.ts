/**
 * Tests of `static/_redirects`, Cloudflare Pages' redirect rules: each short link opens the
 * download page at its platform, as the page reads it, and the invite pages get their shell. (The
 * end-to-end suite checks Pages, emulated by wrangler, follows them.)
 * @module
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDownloadFragment } from './download-fragment.ts';

const redirectsFile = readFileSync(new URL('../../../static/_redirects', import.meta.url), 'utf8');

/** Every rule: its path, its target and its status, in the file's order. */
const rules = redirectsFile
	.split('\n')
	.filter((line) => line !== '' && !line.startsWith('#'))
	.map((line) => line.split(' '));

describe('_redirects', () => {
	it('holds the short links, then the invite pages', () => {
		expect(rules.map(([path, , status]) => `${path ?? ''} ${status ?? ''}`)).toEqual([
			'/apk 302',
			'/android 302',
			'/windows 302',
			'/mac 302',
			'/linux 302',
			'/together/* 200',
			'/fr/together/* 200'
		]);
	});

	it.each([
		['/apk', 'android'],
		['/android', 'android'],
		['/windows', 'windows'],
		['/mac', 'macos'],
		['/linux', 'linux']
	])('opens the download page at its platform from %s', (path, platform) => {
		const target = rules.find(([rulePath]) => rulePath === path)?.[1] ?? '';
		const url = new URL(target, 'https://stargazing.tv');
		expect(url.pathname).toBe('/download');
		expect(parseDownloadFragment(url.hash)).toEqual({ code: undefined, platform });
	});

	it('serves the invite shell for every invite address', () => {
		expect(rules.slice(5).map(([, target]) => target)).toEqual(['/invite', '/invite']);
	});
});
