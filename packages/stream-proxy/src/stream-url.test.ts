/**
 * Tests of the URLs the stream proxy accepts, as written: the URL and host rules, which the
 * conformance cases check on both shells too.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isAllowedStreamUrl } from './stream-url.ts';

describe('isAllowedStreamUrl', () => {
	it.each([
		'https://cdn.example.com/a.m3u8',
		'https://a.b.example.co.uk:8443/path/seg-1.ts?token=a%2Fb&x=1',
		'https://cdn.example.com./a.m3u8',
		'HTTPS://CDN.Example.COM/a.m3u8',
		'https://xn--bcher-kva.example/a.m3u8'
	])('allows %s', (url) => {
		expect(isAllowedStreamUrl(url)).toBe(true);
	});

	it.each([
		['http://cdn.example.com/a.m3u8', 'plain HTTP'],
		['ftp://cdn.example.com/a', 'another scheme'],
		['https://127.0.0.1/a', 'an IPv4 address'],
		['https://0x7f.0.0.1/a', 'an IPv4 address in hexadecimal'],
		['https://2130706433/a', 'an IPv4 address as one number'],
		['https://[::1]/a', 'an IPv6 address'],
		['https://localhost/a', 'localhost'],
		['https://stream.localhost/a', 'a localhost subdomain'],
		['https://intranet/a', 'a single-label host'],
		['https://[::1]:443/a', 'an IPv6 address with a port'],
		['https://127.1/a', 'a shortened IPv4 address'],
		['https://example.1a/a', 'a last label starting with a digit'],
		['https://under_score.example.com/a', 'an underscore'],
		['https://ex..ample.com/a', 'an empty label'],
		['https://cdn.example.com../a', 'two final dots'],
		['https://bücher.example/a', 'a host that is not ASCII'],
		['https://cdn%2Eexample.com/a', 'an escaped host'],
		['https://cdn.example.com:0/a', 'port 0'],
		['https://cdn.example.com:65536/a', 'a port above 65535'],
		['https://cdn.example.com:/a', 'an empty port'],
		['https://user:secret@cdn.example.com/a', 'credentials'],
		['https://@cdn.example.com/a', 'empty credentials'],
		['https://cdn.example.com/a.m3u8#x', 'a fragment'],
		['https://cdn.example.com/a b.m3u8', 'a space'],
		['https://cdn.example.com/a\r\nX: 1', 'a line break'],
		['https://cdn.example.com/a|b', 'a character URLs exclude'],
		['https://cdn.example.com/a%ZZ', 'a broken escape'],
		['https:cdn.example.com/a', 'no authority'],
		['not a url', 'no URL at all'],
		[`https://cdn.example.com/${'a'.repeat(8200)}`, 'an overlong URL']
	])('refuses %s (%s)', (url) => {
		expect(isAllowedStreamUrl(url)).toBe(false);
	});
});
