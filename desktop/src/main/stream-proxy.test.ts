/**
 * Tests of the stream proxy's rules: what it accepts and refuses, what it sends to the stream
 * host, what it passes back, and how it follows redirects. The stream host is a fake
 * `StreamFetch`, answering as `stream-host.ts` does: a response, a redirect left unfollowed, or a
 * timeout.
 * @module
 */

import { PLAYBACK_HEADERS } from '@stargazing/telescope';
import { describe, expect, it, vi } from 'vitest';
import {
	type HostAnswer,
	isAllowedStreamUrl,
	parseStreamRequest,
	proxyStream,
	type StreamFetch
} from './stream-proxy.ts';

const PLAYLIST = 'https://cdn.example.com/hls/master.m3u8';

/** The headers sent with every request: telescope's playback headers, and no compression. */
const SENT_HEADERS = { ...PLAYBACK_HEADERS, 'Accept-Encoding': 'identity' };

/** A request to the proxy with the query `query`. */
function proxyRequest(query: Record<string, string>, init: RequestInit = {}): Request {
	return new Request(`app://stargazing/stream?${new URLSearchParams(query).toString()}`, init);
}

/** A request the fake stream host received. */
interface HostCall {
	readonly url: string;
	readonly headers: Readonly<Record<string, string>>;
}

/**
 * A fake stream host answering every request with `answer()` (a `Response` is answered as
 * such), recording what it was sent.
 */
function fakeHost(answer: () => Response | HostAnswer): {
	fetchStream: StreamFetch;
	calls: HostCall[];
} {
	const calls: HostCall[] = [];
	const fetchStream: StreamFetch = (url, headers) => {
		calls.push({ url: url.href, headers });
		const next = answer();
		return Promise.resolve(next instanceof Response ? { kind: 'response', response: next } : next);
	};
	return { fetchStream, calls };
}

/** A redirect to `location`, as the host's `Location` header gives it. */
function redirectTo(location: string): HostAnswer {
	return { kind: 'redirect', location };
}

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

describe('parseStreamRequest', () => {
	it("accepts a file and a range, with telescope's playback headers", () => {
		const request = proxyRequest({ url: PLAYLIST }, { headers: { range: 'bytes=100-199' } });
		const result = parseStreamRequest(request);
		expect(result).toEqual({
			ok: true,
			value: {
				url: new URL(PLAYLIST),
				headers: { ...SENT_HEADERS, Range: 'bytes=100-199' }
			}
		});
	});

	it("sends telescope's playback headers without a range", () => {
		const result = parseStreamRequest(proxyRequest({ url: PLAYLIST }));
		expect(result).toEqual({
			ok: true,
			value: { url: new URL(PLAYLIST), headers: SENT_HEADERS }
		});
	});

	it.each(['POST', 'PUT', 'DELETE', 'HEAD', 'OPTIONS'])('refuses %s with 405', (method) => {
		expect(parseStreamRequest(proxyRequest({ url: PLAYLIST }, { method }))).toEqual({
			ok: false,
			error: { reason: 'method', status: 405 }
		});
	});

	it('refuses a forbidden file URL', () => {
		for (const query of [{ url: 'https://10.0.0.1/a.m3u8' }, { url: 'file:///etc/passwd' }]) {
			expect(parseStreamRequest(proxyRequest(query))).toEqual({
				ok: false,
				error: { reason: 'url', status: 400 }
			});
		}
	});

	it('refuses a missing URL, and any other or repeated parameter: the page chooses no header', () => {
		const repeated = new Request(
			`app://stargazing/stream?url=${encodeURIComponent(PLAYLIST)}&url=${encodeURIComponent(PLAYLIST)}`
		);
		const refused = [
			proxyRequest({}),
			proxyRequest({ url: PLAYLIST, cookie: 'a=b' }),
			proxyRequest({ url: PLAYLIST, origin: 'https://cinejoy.pk' }),
			proxyRequest({ url: PLAYLIST, referer: 'https://cinejoy.pk/' }),
			repeated
		];
		for (const request of refused) {
			expect(parseStreamRequest(request)).toEqual({
				ok: false,
				error: { reason: 'parameters', status: 400 }
			});
		}
	});

	it.each(['bytes=0-', 'bytes=0-499', 'bytes=-500', 'bytes=7-7', 'bytes=999999999999999-'])(
		'accepts the range %s',
		(range) => {
			const result = parseStreamRequest(proxyRequest({ url: PLAYLIST }, { headers: { range } }));
			expect(result.ok && result.value.headers['Range']).toBe(range);
		}
	);

	it.each([
		'bytes=0-1,5-9',
		'items=0-1',
		'bytes=a-b',
		'bytes=--1',
		'bytes=-',
		'bytes=10-5',
		'bytes=1000000000000000-',
		'Bytes=0-1'
	])('refuses the range %j', (range) => {
		const request = proxyRequest({ url: PLAYLIST }, { headers: { range } });
		expect(parseStreamRequest(request)).toEqual({
			ok: false,
			error: { reason: 'header', status: 400 }
		});
	});
});

describe('proxyStream', () => {
	it('sends only the playback headers and the range', async () => {
		const host = fakeHost(() => new Response('#EXTM3U'));
		const request = proxyRequest(
			{ url: PLAYLIST },
			{
				headers: {
					range: 'bytes=0-',
					cookie: 'session=1',
					'x-custom': 'nope',
					referer: 'https://elsewhere.example/'
				}
			}
		);
		await proxyStream(request, host.fetchStream);
		expect(host.calls).toEqual([
			{ url: PLAYLIST, headers: { ...SENT_HEADERS, Range: 'bytes=0-' } }
		]);
		expect(Object.keys(host.calls[0]?.headers ?? {})).toEqual([
			'Origin',
			'Referer',
			'Accept-Encoding',
			'Range'
		]);
	});

	it('never contacts the host for a refused request', async () => {
		const host = fakeHost(() => new Response('x'));
		const response = await proxyStream(
			proxyRequest({ url: 'http://cdn.example.com/a' }),
			host.fetchStream
		);
		expect(response.status).toBe(400);
		expect(host.calls).toEqual([]);
	});

	it('passes back the status and the allowed headers only', async () => {
		const host = fakeHost(
			() =>
				new Response('0123456789', {
					status: 206,
					headers: {
						'content-type': 'video/mp2t',
						'content-length': '10',
						'content-range': 'bytes 0-9/100',
						'accept-ranges': 'bytes',
						'set-cookie': 'tracking=1',
						'access-control-allow-origin': '*',
						'cache-control': 'max-age=60'
					}
				})
		);
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.status).toBe(206);
		expect([...response.headers.keys()].sort()).toEqual([
			'accept-ranges',
			'content-length',
			'content-range',
			'content-type'
		]);
		expect(response.headers.get('content-range')).toBe('bytes 0-9/100');
		expect(await response.text()).toBe('0123456789');
	});

	it('passes back the media type and charset of Content-Type, normalized', async () => {
		const host = fakeHost(
			() => new Response('x', { headers: { 'content-type': 'Video/MP2T; Charset="binary"; x=1' } })
		);
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.headers.get('content-type')).toBe('video/mp2t; charset=binary');
	});

	it('drops invalid header values', async () => {
		const host = fakeHost(
			() =>
				new Response('x', {
					status: 206,
					headers: {
						'content-type': 'not a type',
						'content-length': '-1',
						'content-range': 'items 1-2/3',
						'accept-ranges': 'pages'
					}
				})
		);
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect([...response.headers.keys()]).toEqual([]);
	});

	it('drops an invalid charset, keeping the media type', async () => {
		const host = fakeHost(
			() => new Response('x', { headers: { 'content-type': 'text/plain; charset=a b' } })
		);
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.headers.get('content-type')).toBe('text/plain');
	});

	it.each(['gzip', 'br'])('answers 502 for a body encoded with %s', async (encoding) => {
		const host = fakeHost(
			() => new Response('x', { headers: { 'content-encoding': encoding, 'content-length': '1' } })
		);
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.status).toBe(502);
	});

	it('passes back a body whose encoding is identity', async () => {
		const host = fakeHost(() => new Response('x', { headers: { 'content-encoding': 'Identity' } }));
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.status).toBe(200);
	});

	it('streams the body through without reading it', async () => {
		const body = new ReadableStream<Uint8Array>();
		const host = fakeHost(() => new Response(body));
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.body).toBe(body);
	});

	it.each([404, 403, 500, 503])('passes back the host error %i', async (status) => {
		const host = fakeHost(() => new Response('denied', { status }));
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.status).toBe(status);
	});

	it('answers a body-less status without a body', async () => {
		const host = fakeHost(
			() => new Response(null, { status: 204, headers: { 'content-type': 'video/mp2t' } })
		);
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.status).toBe(204);
		expect(response.body).toBeNull();
	});

	it.each([300, 304, 305])(
		'answers 502 for the status %i, which the page has no use for',
		async (status) => {
			const host = fakeHost(() => new Response(null, { status }));
			const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
			expect(response.status).toBe(502);
		}
	);

	it('answers 502 for the whole file in answer to a range from a later byte, and cancels its body', async () => {
		const cancel = vi.fn<() => void>();
		const host = fakeHost(() => new Response(new ReadableStream({ cancel })));
		const request = proxyRequest({ url: PLAYLIST }, { headers: { range: 'bytes=10-19' } });
		const response = await proxyStream(request, host.fetchStream);
		expect(response.status).toBe(502);
		expect(cancel).toHaveBeenCalledOnce();
	});

	it('passes back the whole file in answer to a range from the first byte', async () => {
		const host = fakeHost(() => new Response('#EXTM3U'));
		const request = proxyRequest({ url: PLAYLIST }, { headers: { range: 'bytes=0-1023' } });
		const response = await proxyStream(request, host.fetchStream);
		expect(response.status).toBe(200);
		expect(await response.text()).toBe('#EXTM3U');
	});

	it('passes back a partial answer to a range', async () => {
		const host = fakeHost(() => new Response('x', { status: 206 }));
		const request = proxyRequest({ url: PLAYLIST }, { headers: { range: 'bytes=10-10' } });
		const response = await proxyStream(request, host.fetchStream);
		expect(response.status).toBe(206);
	});

	it('answers 502 when the host is unreachable', async () => {
		const fetchStream: StreamFetch = () => Promise.reject(new TypeError('fetch failed'));
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), fetchStream);
		expect(response.status).toBe(502);
	});

	it('follows a redirect to an allowed URL, with the same headers', async () => {
		const answers = [
			redirectTo('https://media.example.net/moved/master.m3u8'),
			new Response('#EXTM3U', { status: 206 })
		];
		const host = fakeHost(() => answers.shift() ?? new Response(null, { status: 500 }));
		const response = await proxyStream(
			proxyRequest({ url: PLAYLIST }, { headers: { range: 'bytes=0-' } }),
			host.fetchStream
		);
		expect(response.status).toBe(206);
		expect(await response.text()).toBe('#EXTM3U');
		const headers = { ...SENT_HEADERS, Range: 'bytes=0-' };
		expect(host.calls).toEqual([
			{ url: PLAYLIST, headers },
			{ url: 'https://media.example.net/moved/master.m3u8', headers }
		]);
	});

	it('resolves a relative redirect against the URL it came from', async () => {
		const answers = [redirectTo('../moved/master.m3u8'), new Response('#EXTM3U')];
		const host = fakeHost(() => answers.shift() ?? new Response(null, { status: 500 }));
		await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(host.calls.map(({ url }) => url)).toEqual([
			PLAYLIST,
			'https://cdn.example.com/moved/master.m3u8'
		]);
	});

	it('answers 502 for a redirect status without a usable Location', async () => {
		const host = fakeHost(() => new Response(null, { status: 302 }));
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.status).toBe(502);
	});

	it('resolves a query-only redirect against the file it came from', async () => {
		const answers = [redirectTo('?token=2'), new Response('#EXTM3U')];
		const host = fakeHost(() => answers.shift() ?? new Response(null, { status: 500 }));
		await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(host.calls.map(({ url }) => url)).toEqual([PLAYLIST, `${PLAYLIST}?token=2`]);
	});

	it.each([
		['http://cdn.example.com/a.m3u8', 'plain HTTP'],
		['https://192.168.1.1/a.m3u8', 'an IP address'],
		['https://localhost/a.m3u8', 'localhost'],
		['', 'nowhere'],
		['https:a.m3u8', 'a scheme without an authority'],
		['/a b.m3u8', 'a space'],
		['//cdn.example.com:70000/a.m3u8', 'an invalid port']
	])('refuses a redirect to %j (%s) with 502', async (location) => {
		const host = fakeHost(() => redirectTo(location));
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.status).toBe(502);
		expect(host.calls).toHaveLength(1);
	});

	it('gives up after five redirects', async () => {
		const host = fakeHost(() => redirectTo(PLAYLIST));
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.status).toBe(502);
		expect(host.calls).toHaveLength(6);
	});

	it("hands the page's cancellation to the host's body", async () => {
		const cancel = vi.fn<() => void>();
		const body = new ReadableStream<Uint8Array>({ cancel });
		const host = fakeHost(() => new Response(body));
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		await response.body?.cancel();
		expect(cancel).toHaveBeenCalledOnce();
	});

	it('answers 504 when a host takes too long to answer', async () => {
		const host = fakeHost(() => ({ kind: 'timeout' }));
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.status).toBe(504);
	});

	it('answers 504 when the target of a redirect takes too long to answer', async () => {
		const answers: HostAnswer[] = [redirectTo('https://media.example.net/a.m3u8')];
		const host = fakeHost(() => answers.shift() ?? { kind: 'timeout' });
		const response = await proxyStream(proxyRequest({ url: PLAYLIST }), host.fetchStream);
		expect(response.status).toBe(504);
		expect(host.calls).toHaveLength(2);
	});
});
