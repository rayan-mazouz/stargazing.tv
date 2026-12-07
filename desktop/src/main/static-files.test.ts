/**
 * Tests of the mapping from `app://` paths to the app's files.
 * @module
 */

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appFilePath, contentTypeOf, isAppRoute } from './static-files.ts';

const ROOT = join('/', 'srv', 'app');

describe('appFilePath', () => {
	it('maps the root to index.html and paths to files under the root', () => {
		expect(appFilePath(ROOT, '/')).toBe(join(ROOT, 'index.html'));
		expect(appFilePath(ROOT, '/_app/version.json')).toBe(join(ROOT, '_app', 'version.json'));
		expect(appFilePath(ROOT, '/fonts/Horizon%20Sans.woff2')).toBe(
			join(ROOT, 'fonts', 'Horizon Sans.woff2')
		);
	});

	it('resolves dots that stay inside the root', () => {
		expect(appFilePath(ROOT, '/_app/../index.html')).toBe(join(ROOT, 'index.html'));
	});

	it.each([
		'/..',
		'/../etc/passwd',
		'/%2e%2e/etc/passwd',
		'/_app/%2e%2e/%2e%2e/etc/passwd',
		'/..%5c..%5cwindows',
		'/a\\b',
		'/%00',
		'/%E0%A4%A',
		'relative'
	])('refuses %s', (pathname) => {
		expect(appFilePath(ROOT, pathname)).toBeUndefined();
	});
});

describe('isAppRoute', () => {
	it('treats extension-less paths as routes and others as files', () => {
		expect(isAppRoute('/')).toBe(true);
		expect(isAppRoute('/title/movie/550')).toBe(true);
		expect(isAppRoute('/_app/immutable/start.js')).toBe(false);
		expect(isAppRoute('/favicon.png')).toBe(false);
	});
});

describe('contentTypeOf', () => {
	it('knows the build’s kinds of files and falls back to bytes', () => {
		expect(contentTypeOf('/a/index.html')).toBe('text/html; charset=utf-8');
		expect(contentTypeOf('/a/app.JS')).toBe('text/javascript; charset=utf-8');
		expect(contentTypeOf('/a/font.woff2')).toBe('font/woff2');
		expect(contentTypeOf('/a/crush.wasm')).toBe('application/wasm');
		expect(contentTypeOf('/a/_headers')).toBe('application/octet-stream');
	});
});
