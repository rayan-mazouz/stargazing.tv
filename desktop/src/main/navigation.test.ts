/**
 * Tests of the navigation rules: what stays in the window, what opens in the system browser,
 * and what is refused.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isExternalLink, navigationDecision, newWindowDecision } from './navigation.ts';

const ORIGIN = 'app://stargazing';

describe('navigationDecision', () => {
	it('keeps navigations within the page origin', () => {
		expect(navigationDecision('app://stargazing/', ORIGIN)).toBe('stay');
		expect(navigationDecision('app://stargazing/title/movie/550?x=1#y', ORIGIN)).toBe('stay');
	});

	it.each([
		'https://www.imdb.com/title/tt0137523/',
		'https://www.imdb.com/name/nm0000093/',
		'https://www.instagram.com/bradpitt/',
		'https://x.com/bradpitt',
		'https://www.facebook.com/BradPitt',
		'https://www.tiktok.com/@bradpitt'
	])('opens %s in the system browser', (url) => {
		expect(navigationDecision(url, ORIGIN)).toBe('openExternally');
		expect(newWindowDecision(url)).toBe('openExternally');
	});

	it.each([
		'app://elsewhere/',
		'app://user@stargazing/',
		'http://example.com/',
		'file:///etc/passwd',
		'javascript:alert(1)',
		'data:text/html,hi',
		'stargazing://together/7KQ2M9XD',
		'app://stargazing/stream?url=https%3A%2F%2Fcdn.example.com%2Fa.ts&headers=cinejoy',
		'https://user:secret@example.com/',
		'not a url'
	])('refuses %s', (url) => {
		expect(navigationDecision(url, ORIGIN)).toBe('refuse');
	});

	it('follows the dev server origin in development', () => {
		expect(navigationDecision('http://localhost:5173/settings', 'http://localhost:5173')).toBe(
			'stay'
		);
		expect(navigationDecision('http://localhost:5174/', 'http://localhost:5173')).toBe('refuse');
	});
});

describe('newWindowDecision', () => {
	it('never opens a window: https links open outside, the rest is refused', () => {
		expect(newWindowDecision('https://www.imdb.com/title/tt0137523/')).toBe('openExternally');
		expect(newWindowDecision('app://stargazing/')).toBe('refuse');
		expect(newWindowDecision('http://example.com/')).toBe('refuse');
		expect(newWindowDecision('about:blank')).toBe('refuse');
	});
});

describe('isExternalLink', () => {
	it('refuses an overlong link', () => {
		expect(isExternalLink(`https://example.com/${'a'.repeat(2100)}`)).toBe(false);
	});
});
