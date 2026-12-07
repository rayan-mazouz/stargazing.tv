/**
 * Tests of the URLs the stream proxy accepts, as written (the URL and host rules, which the
 * conformance cases check on both shells too), and of the strict form the app writes them in.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isAllowedStreamUrl, strictStreamUrl } from './stream-url.ts';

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
		['/hls/master.m3u8', 'a relative URL'],
		['not a url', 'no URL at all'],
		[`https://cdn.example.com/${'a'.repeat(8200)}`, 'an overlong URL']
	])('refuses %s (%s)', (url) => {
		expect(isAllowedStreamUrl(url)).toBe(false);
	});
});

describe('strictStreamUrl', () => {
	it.each([
		['https://cdn.example.com/a|b.ts', 'https://cdn.example.com/a%7Cb.ts', 'a vertical bar'],
		['https://cdn.example.com/a[1].ts', 'https://cdn.example.com/a%5B1%5D.ts', 'brackets'],
		['https://cdn.example.com/a{1}.ts', 'https://cdn.example.com/a%7B1%7D.ts', 'braces'],
		['https://cdn.example.com/a`b.ts', 'https://cdn.example.com/a%60b.ts', 'a grave accent'],
		['https://cdn.example.com/a^b.ts', 'https://cdn.example.com/a%5Eb.ts', 'a caret'],
		[
			'https://cdn.example.com/a.ts?q=%ZZ',
			'https://cdn.example.com/a.ts?q=%25ZZ',
			'a broken escape'
		],
		[
			'https://cdn.example.com/a.ts?q=%4',
			'https://cdn.example.com/a.ts?q=%254',
			'a truncated escape'
		],
		[
			'https://cdn.example.com/a.ts?q=%',
			'https://cdn.example.com/a.ts?q=%25',
			'a final percent sign'
		],
		[
			'https://cdn.example.com/a%2Fb%e2%82%ac.ts',
			'https://cdn.example.com/a%2Fb%e2%82%ac.ts',
			'valid escapes'
		],
		['https://cdn.example.com/a.m3u8#t=10', 'https://cdn.example.com/a.m3u8', 'a fragment'],
		['https://cdn.example.com/a.m3u8#', 'https://cdn.example.com/a.m3u8', 'an empty fragment'],
		[
			'https://cdn.example.com/a.m3u8#x|y',
			'https://cdn.example.com/a.m3u8',
			'a fragment with a vertical bar'
		],
		['https://cdn.example.com/a b.ts', 'https://cdn.example.com/a%20b.ts', 'a space'],
		[
			'https://cdn.example.com/a"<>.ts',
			'https://cdn.example.com/a%22%3C%3E.ts',
			'quotes and angle brackets'
		],
		['https://cdn.example.com/a\\b.ts', 'https://cdn.example.com/a/b.ts', 'a backslash'],
		['https://cdn.example.com/a\tb\n.ts\r', 'https://cdn.example.com/ab.ts', 'tabs and newlines'],
		['HTTPS://CDN.Example.COM./a.m3u8', 'https://cdn.example.com./a.m3u8', 'capitals'],
		[
			'https://bücher.example/a.m3u8',
			'https://xn--bcher-kva.example/a.m3u8',
			'a host that is not ASCII'
		],
		['https://cdn.example.com:443/a.m3u8', 'https://cdn.example.com/a.m3u8', 'the default port'],
		['https://cdn.example.com:/a.m3u8', 'https://cdn.example.com/a.m3u8', 'an empty port'],
		[
			'https:\\\\cdn.example.com/a.m3u8',
			'https://cdn.example.com/a.m3u8',
			'backslashes for slashes'
		],
		['https:cdn.example.com/a.m3u8', 'https://cdn.example.com/a.m3u8', 'no slashes'],
		[
			'https://cdn.example.com/film/é.ts',
			'https://cdn.example.com/film/%C3%A9.ts',
			'a character that is not ASCII'
		],
		[
			'https://cdn.example.com/🎬.ts',
			'https://cdn.example.com/%F0%9F%8E%AC.ts',
			'a character outside the BMP'
		],
		[
			'https://cdn.example.com/a\uD800b.ts',
			'https://cdn.example.com/a%EF%BF%BDb.ts',
			'a lone surrogate'
		]
	])('writes %s as %s (%s)', (url, strict) => {
		expect(strictStreamUrl(url)).toStrictEqual({ ok: true, value: strict });
		expect(isAllowedStreamUrl(strict)).toBe(true);
	});

	it.each([
		'https://cdn.example.com/hls/master.m3u8',
		"https://sv4.stream-cdn.example.net:8443/v2/Ab_c-D~e.!$&'()*+,;=:@/seg-001.ts?token=a%2Fb&exp=1765000000",
		'https://xn--bcher-kva.example/a.m3u8'
	])('leaves %s as it is', (url) => {
		expect(strictStreamUrl(url)).toStrictEqual({ ok: true, value: url });
	});

	it.each([
		[
			'https://cdn.example.com/hls/1080p/seg-1.ts?sig=x|y^z&range=[0,10]#t=5',
			'https://cdn.example.com/hls/1080p/seg-1.ts?sig=x%7Cy%5Ez&range=%5B0,10%5D'
		],
		[
			'https://p7.example-cdn.net/{token}/master.m3u8?k=`abc`&e=%ZZ',
			'https://p7.example-cdn.net/%7Btoken%7D/master.m3u8?k=%60abc%60&e=%25ZZ'
		],
		[
			'https://media.example.org:444/v/a%20b/index.m3u8?q=50%&x=%41',
			'https://media.example.org:444/v/a%20b/index.m3u8?q=50%25&x=%41'
		]
	])('writes the stream host URL %s strictly', (url, strict) => {
		expect(strictStreamUrl(url)).toStrictEqual({ ok: true, value: strict });
	});

	it('writes a strict URL as it is', () => {
		const once = strictStreamUrl('https://cdn.example.com/a|b%ZZ.ts#x');
		expect(once).toStrictEqual({ ok: true, value: 'https://cdn.example.com/a%7Cb%25ZZ.ts' });
		expect(strictStreamUrl('https://cdn.example.com/a%7Cb%25ZZ.ts')).toStrictEqual(once);
	});

	it.each([
		['http://cdn.example.com/a.m3u8', 'plain HTTP'],
		['ftp://cdn.example.com/a.m3u8', 'another scheme'],
		['https://127.0.0.1/a.m3u8', 'an IPv4 address'],
		['https://0x7f.1/a.m3u8', 'an IPv4 address URL writes in decimal'],
		['https://[::1]/a.m3u8', 'an IPv6 address'],
		['https://localhost/a.m3u8', 'localhost'],
		['https://stream.localhost/a.m3u8', 'a name under localhost'],
		['https://intranet/a.m3u8', 'a single-label host'],
		['https://cdn.example.com:0/a.m3u8', 'port 0'],
		['https://cdn.example.com:65536/a.m3u8', 'a port above 65535'],
		['https://user:secret@cdn.example.com/a.m3u8', 'credentials'],
		['https://cdn|example.com/a.m3u8', 'a host with a vertical bar'],
		['#https://cdn.example.com/a.m3u8', 'nothing before the fragment'],
		['/hls/master.m3u8', 'a relative URL'],
		['not a url', 'no URL at all']
	])('refuses %s (%s)', (url) => {
		expect(strictStreamUrl(url)).toStrictEqual({ ok: false, error: 'notAllowed' });
	});

	it('refuses a URL that grows too long once written strictly', () => {
		const url = `https://cdn.example.com/${'|'.repeat(2800)}`;
		expect(url.length).toBeLessThan(8192);
		expect(strictStreamUrl(url)).toStrictEqual({ ok: false, error: 'tooLong' });
	});
});
