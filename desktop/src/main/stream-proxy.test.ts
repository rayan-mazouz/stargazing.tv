/**
 * Tests of the stream proxy's rules: what it accepts and refuses, what it sends to the stream
 * host, what it passes back, and how it follows redirects; and of its one `POST`, at the bounds
 * of its body and its answer. The stream host is a fake
 * `StreamFetch`, answering as `stream-host.ts` does: a response, a redirect left unfollowed, or a
 * timeout.
 * @module
 */

import { STREAM_PROXY_RULES } from '@stargazing/stream-proxy';
import { PLAYBACK_HEADERS } from '@stargazing/telescope';
import { describe, expect, it, vi } from 'vitest';
import {
	type HostAnswer,
	parseStreamPost,
	parseStreamRequest,
	proxyStream,
	type StreamFetch
} from './stream-proxy.ts';

const PLAYLIST = 'https://cdn.example.com/hls/master.m3u8';

/** The headers sent with every request naming cinejoy's set: its playback headers, and no compression. */
const SENT_HEADERS = { ...PLAYBACK_HEADERS.cinejoy, 'Accept-Encoding': 'identity' };

/** A request to the proxy with the query `query`, naming cinejoy's header set unless it names one. */
function proxyRequest(query: Record<string, string>, init: RequestInit = {}): Request {
	const parameters = new URLSearchParams({ headers: 'cinejoy', ...query });
	return new Request(`app://stargazing/stream?${parameters.toString()}`, init);
}

/** A request the fake stream host received. */
interface HostCall {
	readonly url: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly body: string | undefined;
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
	const fetchStream: StreamFetch = (url, headers, body) => {
		calls.push({ url: url.href, headers, body });
		const next = answer();
		return Promise.resolve(next instanceof Response ? { kind: 'response', response: next } : next);
	};
	return { fetchStream, calls };
}

/** A redirect to `location`, as the host's `Location` header gives it. */
function redirectTo(location: string): HostAnswer {
	return { kind: 'redirect', location };
}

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

	it('sends the playback headers of the set the page names', () => {
		const result = parseStreamRequest(proxyRequest({ url: PLAYLIST, headers: 'megaplay' }));
		expect(result).toEqual({
			ok: true,
			value: {
				url: new URL(PLAYLIST),
				headers: { ...PLAYBACK_HEADERS.megaplay, 'Accept-Encoding': 'identity' }
			}
		});
	});

	it('refuses a header set telescope has none of', () => {
		for (const headers of ['', 'other', 'Cinejoy', 'constructor']) {
			expect(parseStreamRequest(proxyRequest({ url: PLAYLIST, headers }))).toEqual({
				ok: false,
				error: { reason: 'headerSet', status: 400 }
			});
		}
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

	it('refuses a missing URL or header set, and any other or repeated parameter: the page chooses no header', () => {
		const url = `url=${encodeURIComponent(PLAYLIST)}`;
		const refused = [
			new Request(`app://stargazing/stream?${url}&${url}`),
			new Request(`app://stargazing/stream?${url}`),
			new Request(`app://stargazing/stream?${url}&headers=cinejoy&headers=cinejoy`),
			proxyRequest({ url: PLAYLIST, cookie: 'a=b' }),
			proxyRequest({ url: PLAYLIST, origin: 'https://cinejoy.pk' }),
			proxyRequest({ url: PLAYLIST, referer: 'https://cinejoy.pk/' }),
			proxyRequest({})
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

	it('answers 502 for the whole file in answer to a range, and cancels its body', async () => {
		const cancel = vi.fn<() => void>();
		const host = fakeHost(() => new Response(new ReadableStream({ cancel })));
		const request = proxyRequest({ url: PLAYLIST }, { headers: { range: 'bytes=10-19' } });
		const response = await proxyStream(request, host.fetchStream);
		expect(response.status).toBe(502);
		expect(cancel).toHaveBeenCalledOnce();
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

describe('the one POST', () => {
	const { post } = STREAM_PROXY_RULES;

	/** The `POST` of `body` to the proxy, naming `url` (the rules' by default) and Moviez's set. */
	function postRequest(body: string, url = post.url, init: RequestInit = {}): Request {
		const parameters = new URLSearchParams({ url, headers: post.headerSet });
		return new Request(`app://stargazing/stream?${parameters.toString()}`, {
			...init,
			method: post.method,
			body
		});
	}

	/** A body holding a token of `length` characters. */
	function tokenBody(length: number): string {
		return `{"t":"${'a'.repeat(length)}"}`;
	}

	it("sends the body with Moviez's headers and the rules' Content-Type, never the page's headers", async () => {
		const host = fakeHost(
			() => new Response('{}', { headers: { 'content-type': 'application/json' } })
		);
		const request = postRequest('{"t":"abc.def"}', post.url, {
			headers: { 'content-type': 'text/plain', cookie: 'session=1', range: 'bytes=0-' }
		});
		const response = await proxyStream(request, host.fetchStream);
		expect(response.status).toBe(200);
		expect(host.calls).toEqual([
			{
				url: post.url,
				headers: {
					...PLAYBACK_HEADERS.moviez,
					'Accept-Encoding': 'identity',
					'Content-Type': 'application/json'
				},
				body: '{"t":"abc.def"}'
			}
		]);
	});

	it('accepts the longest token, and refuses a longer one without asking the host', async () => {
		expect((await parseStreamPost(postRequest(tokenBody(2048)))).ok).toBe(true);
		const host = fakeHost(() => new Response('{}'));
		const response = await proxyStream(postRequest(tokenBody(2049)), host.fetchStream);
		expect(response.status).toBe(400);
		expect(host.calls).toEqual([]);
	});

	it('refuses a body over its size cap', async () => {
		const body = `{"t":"${'a'.repeat(post.maxBodyBytes)}"}`;
		expect(await parseStreamPost(postRequest(body))).toEqual({
			ok: false,
			error: { reason: 'body', status: 400 }
		});
	});

	it('refuses a body that is not UTF-8', async () => {
		const bytes = new Uint8Array([...new TextEncoder().encode('{"t":"a'), 0xff, 0x22, 0x7d]);
		const parameters = new URLSearchParams({ url: post.url, headers: post.headerSet });
		const request = new Request(`app://stargazing/stream?${parameters.toString()}`, {
			method: post.method,
			body: bytes
		});
		expect(await parseStreamPost(request)).toEqual({
			ok: false,
			error: { reason: 'body', status: 400 }
		});
	});

	it('refuses another URL or set before reading the body', async () => {
		expect(await parseStreamPost(postRequest('{"t":"a"}', 'https://api.moviez.ac/'))).toEqual({
			ok: false,
			error: { reason: 'url', status: 400 }
		});
		const parameters = new URLSearchParams({ url: post.url, headers: 'cinejoy' });
		const request = new Request(`app://stargazing/stream?${parameters.toString()}`, {
			method: post.method,
			body: '{"t":"a"}'
		});
		expect(await parseStreamPost(request)).toEqual({
			ok: false,
			error: { reason: 'headerSet', status: 400 }
		});
	});

	it('passes back an answer as long as its cap, whole, and refuses a longer one with 502', async () => {
		const longest = 'x'.repeat(post.maxResponseBytes);
		const fits = await proxyStream(
			postRequest('{"t":"a"}'),
			fakeHost(() => new Response(longest)).fetchStream
		);
		expect(fits.status).toBe(200);
		expect(await fits.text()).toBe(longest);
		const cancel = vi.fn<() => void>();
		const tooLong = new ReadableStream<Uint8Array>({
			pull(controller) {
				controller.enqueue(new TextEncoder().encode(`${longest}x`));
			},
			cancel
		});
		const response = await proxyStream(
			postRequest('{"t":"a"}'),
			fakeHost(() => new Response(tooLong)).fetchStream
		);
		expect(response.status).toBe(502);
		expect(cancel).toHaveBeenCalledOnce();
	});

	it('answers 502 when the answer fails to arrive', async () => {
		const failing = new ReadableStream<Uint8Array>({
			pull(controller) {
				controller.error(new Error('the stream host sent nothing for too long'));
			}
		});
		const response = await proxyStream(
			postRequest('{"t":"a"}'),
			fakeHost(() => new Response(failing)).fetchStream
		);
		expect(response.status).toBe(502);
	});

	it('passes back the status and Content-Type only', async () => {
		const host = fakeHost(
			() =>
				new Response('{"hls":""}', {
					status: 201,
					headers: {
						'content-type': 'Application/JSON; charset=UTF-8',
						'content-length': '10',
						'set-cookie': 'a=b',
						'access-control-allow-origin': '*'
					}
				})
		);
		const response = await proxyStream(postRequest('{"t":"a"}'), host.fetchStream);
		expect(response.status).toBe(201);
		expect([...response.headers]).toEqual([['content-type', 'application/json; charset=UTF-8']]);
		expect(await response.text()).toBe('{"hls":""}');
	});

	it('never follows a redirect', async () => {
		const host = fakeHost(() => redirectTo(post.url));
		const response = await proxyStream(postRequest('{"t":"a"}'), host.fetchStream);
		expect(response.status).toBe(502);
		expect(host.calls).toHaveLength(1);
	});
});
