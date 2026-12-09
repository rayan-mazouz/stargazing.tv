/**
 * Tests of the feed provider's addresses: a feed is asked for at a plain address the edge cache
 * can answer, in the app path's folder, the release's files resolve inside that folder, and
 * messages never carry the app path.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { feedUrl, folderUrl, maskedText } from './feed-provider.ts';

const BASE = 'https://download.stargazing.tv/0123456789abcdef0123456789abcdef';

describe('the feed provider', () => {
	it('asks for a feed in the folder, without a query string', () => {
		expect(feedUrl(folderUrl(BASE), 'latest-linux.yml').href).toBe(
			'https://download.stargazing.tv/0123456789abcdef0123456789abcdef/latest-linux.yml'
		);
	});

	it('keeps no query string or fragment the folder carries', () => {
		expect(feedUrl(folderUrl(`${BASE}/?noCache=1#x`), 'latest.yml').href).toBe(
			'https://download.stargazing.tv/0123456789abcdef0123456789abcdef/latest.yml'
		);
	});

	it('resolves files inside the folder, with or without its trailing slash', () => {
		expect(new URL('1.2.3/stargazing-1.2.3.exe', folderUrl(BASE)).href).toBe(
			'https://download.stargazing.tv/0123456789abcdef0123456789abcdef/1.2.3/stargazing-1.2.3.exe'
		);
		expect(folderUrl(`${BASE}/`).href).toBe(`${BASE}/`);
	});
});

describe('maskedText', () => {
	it('masks the app path in an error electron-updater gives', () => {
		const error = new Error(`HttpError: 404 Not Found "method: GET url: ${BASE}/latest.yml"`);
		expect(maskedText(error, BASE)).toBe(
			'HttpError: 404 Not Found "method: GET url: https://download.stargazing.tv/{app path}/latest.yml"'
		);
	});

	it('masks every occurrence, in an address or alone', () => {
		expect(maskedText(`${BASE}/1.2.3/a.exe in 0123456789abcdef0123456789abcdef`, BASE)).toBe(
			'https://download.stargazing.tv/{app path}/1.2.3/a.exe in {app path}'
		);
	});
});
