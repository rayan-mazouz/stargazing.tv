/**
 * Tests of `static/_headers`, the response headers Cloudflare Pages adds to every page: the
 * security headers AGENTS.md requires, and a Permissions-Policy that allows our own page only
 * what playing video needs.
 * @module
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const headersFile = readFileSync(new URL('../../../static/_headers', import.meta.url), 'utf8');

/** The headers of one `_headers` rule, by name, from the lines indented under its path. */
function headersOf(path: string): ReadonlyMap<string, string> {
	const lines = headersFile.split('\n');
	const start = lines.indexOf(path);
	expect(start).toBeGreaterThanOrEqual(0);
	const headers = new Map<string, string>();
	for (const line of lines.slice(start + 1)) {
		if (!line.startsWith('  ')) break;
		const separator = line.indexOf(':');
		headers.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
	}
	return headers;
}

describe('_headers', () => {
	const everyPage = headersOf('/*');

	it('sends the security headers on every page', () => {
		expect(everyPage.get('Content-Security-Policy')).toBe("frame-ancestors 'none'");
		expect(everyPage.get('X-Content-Type-Options')).toBe('nosniff');
		expect(everyPage.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
		expect(everyPage.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
	});

	it('allows what playing video needs to our own page only', () => {
		const policy = everyPage.get('Permissions-Policy') ?? '';
		for (const feature of ['autoplay', 'fullscreen', 'picture-in-picture', 'screen-wake-lock']) {
			expect(policy).toContain(`${feature}=(self)`);
		}
	});

	it('denies the powerful features the app never uses', () => {
		const policy = everyPage.get('Permissions-Policy') ?? '';
		for (const feature of [
			'camera',
			'microphone',
			'geolocation',
			'payment',
			'usb',
			'encrypted-media'
		]) {
			expect(policy).toContain(`${feature}=()`);
		}
	});

	it('caches hashed build assets forever', () => {
		expect(headersOf('/_app/immutable/*').get('Cache-Control')).toBe(
			'public, max-age=31536000, immutable'
		);
	});
});
