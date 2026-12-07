/**
 * The stream proxy, at `app://stargazing/stream?url=…`. Stream hosts serve their playlists and
 * segments only to requests carrying the playback headers telescope declares
 * (`PLAYBACK_HEADERS`: `Origin` and `Referer`), which a page can't set. The player asks this
 * same-origin URL instead, and the main process fetches the file natively with those headers,
 * so the content security policy allows no stream host.
 *
 * The rules (`AGENTS.md`, Streams): only `GET`, with an optional single `Range`; the query holds
 * `url` alone, an `https:` URL whose host is a public domain name, never an IP address, written
 * with URL characters only (no repair of a malformed one); the page never
 * chooses a header: the proxy sends telescope's playback headers, the range and
 * `Accept-Encoding: identity`, nothing else, and refuses a compressed body;
 * no cookies or credentials; the body streamed through, never buffered; and only the status,
 * `Content-Type`, `Content-Length`, `Content-Range` and `Accept-Ranges` passed back, each only
 * when its value is valid. Redirects
 * are followed here, each target checked by the same rules and asked with the same headers. A host
 * that doesn't answer in time is a `504`.
 * @module
 */

import { PLAYBACK_HEADERS } from '@stargazing/telescope';

/** The path of the proxy under the app's origin. */
export const STREAM_PROXY_PATH = '/stream';

/** The longest URL accepted: stream URLs are long, but never this long. */
const MAX_URL_LENGTH = 8192;

/** How many redirects a request may follow before it fails. */
const MAX_REDIRECTS = 5;

/** The response headers passed back besides `Content-Type`, each with its valid values. */
const PASSED_HEADERS: ReadonlyMap<string, RegExp> = new Map([
	['content-length', /^[0-9]{1,18}$/],
	['content-range', /^bytes (?:[0-9]{1,18}-[0-9]{1,18}|\*)\/(?:[0-9]{1,18}|\*)$/],
	['accept-ranges', /^(?:bytes|none)$/]
]);

/** A media type, lowercased: `video/mp2t`. */
const MEDIA_TYPE = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/;

/** The value of a `charset` parameter. */
const CHARSET = /^[A-Za-z0-9!#$%&'+.^_`|~-]+$/;

/**
 * The encoding asked of hosts: the body as stored, so `Content-Length` stays true and the page
 * gets the bytes the host sent.
 */
const ENCODING = 'identity';

/** Statuses whose response has no body (the `Response` constructor refuses one). */
export const NULL_BODY_STATUSES: ReadonlySet<number> = new Set([204, 205, 304]);

/** A single byte range: `bytes=start-`, `bytes=start-end` or `bytes=-suffix`. */
const RANGE_PATTERN = /^bytes=([0-9]{1,15})?-([0-9]{1,15})?$/;

/** A request the proxy accepted: the file to fetch and the headers to send for it. */
export interface StreamRequest {
	/** The file's URL. */
	readonly url: URL;
	/**
	 * The headers sent to the stream host: telescope's playback headers, `Accept-Encoding`, and the
	 * range, if any.
	 */
	readonly headers: Readonly<Record<string, string>>;
}

/** Why a request was refused, with the status it is answered with. */
export type StreamRequestRefusal =
	| { readonly reason: 'method'; readonly status: 405 }
	| { readonly reason: 'parameters'; readonly status: 400 }
	| { readonly reason: 'url'; readonly status: 400 }
	| { readonly reason: 'header'; readonly status: 400 };

/** The result of {@link parseStreamRequest}. */
export type StreamRequestResult =
	| { readonly ok: true; readonly value: StreamRequest }
	| { readonly ok: false; readonly error: StreamRequestRefusal };

/**
 * What a stream host answered one request with: a response, a redirect not yet followed, or
 * nothing in time.
 */
export type HostAnswer =
	| { readonly kind: 'response'; readonly response: Response }
	| { readonly kind: 'redirect'; readonly location: string }
	| { readonly kind: 'timeout' };

/**
 * Asks a stream host for `url` with exactly `headers`, without credentials, cache or redirects:
 * a redirect is answered as such, unfollowed. Rejects when the host can't be reached. The page
 * gives up on a request by cancelling the response's body, which releases the host's request;
 * a host that answers too slowly is answered `timeout`. In the app, `net.request` of a session
 * that keeps nothing (`stream-host.ts`); in tests, a fake.
 */
export type StreamFetch = (
	url: URL,
	headers: Readonly<Record<string, string>>
) => Promise<HostAnswer>;

/**
 * The characters a URL may hold: RFC 3986's, without `#` (no fragment) or brackets (no IPv6
 * literal), each `%` starting an escape. Spaces, line breaks and non-ASCII characters are refused
 * rather than encoded, so the URL checked is the URL asked.
 */
const URL_CHARACTERS = /^(?:[A-Za-z0-9._~!$&'()*+,;=:@/?-]|%[0-9A-Fa-f]{2})*$/;

/** How a URL the proxy accepts starts, in any case: an `https:` URL with an authority. */
const URL_PREFIX = 'https://';

/** A URL's authority: a host and an optional port, without credentials. */
const AUTHORITY = /^([^:]*)(?::([0-9]{1,5}))?$/;

/** The highest port number. */
const MAX_PORT = 65_535;

/** The longest domain name. */
const MAX_HOST_LENGTH = 253;

/** A label of a domain name: letters, digits and inner hyphens. */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * The last label of a domain name, which starts with a letter: a host whose last label is numeric
 * is an IPv4 address in some notation (`127.1`, `0x7f.1`).
 */
const LAST_LABEL = /^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Last labels that name the device itself. */
const LOCAL_NAMES: ReadonlySet<string> = new Set(['localhost']);

/** A reference that names its scheme, so is resolved against nothing. */
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

/**
 * Whether `host` (as written in a URL) is a public domain name: at least two dotted labels (an
 * optional final dot allowed), the last starting with a letter and not `localhost`. IP addresses
 * in every notation, single-label names and anything under `localhost` are refused.
 */
function isPublicDomainName(host: string): boolean {
	const name = host.toLowerCase().replace(/\.$/, '');
	if (name === '' || name.length > MAX_HOST_LENGTH) return false;
	const labels = name.split('.');
	const last = labels.at(-1) ?? '';
	if (labels.length < 2 || !labels.every((label) => LABEL.test(label))) return false;
	return LAST_LABEL.test(last) && !LOCAL_NAMES.has(last);
}

/**
 * Whether `text` is a URL the proxy may contact: written with URL characters only, `https:`, with
 * an authority that is a public domain name and an optional port, and no credentials or fragment.
 * The rules read the URL as written, not as a lenient parser would repair it.
 *
 * @example
 * isAllowedStreamUrl('https://cdn.example.com/a.m3u8'); // true
 * isAllowedStreamUrl('https://127.0.0.1/a.m3u8'); // false
 */
export function isAllowedStreamUrl(text: string): boolean {
	if (text.length > MAX_URL_LENGTH || !URL_CHARACTERS.test(text)) return false;
	if (text.slice(0, URL_PREFIX.length).toLowerCase() !== URL_PREFIX) return false;
	const [authority = ''] = text.slice(URL_PREFIX.length).split(/[/?]/, 1);
	const [, host = '', port] = AUTHORITY.exec(authority) ?? [];
	if (port !== undefined && (Number(port) < 1 || Number(port) > MAX_PORT)) return false;
	return isPublicDomainName(host) && URL.canParse(text);
}

/**
 * The target of a redirect to `location` from `from`, or `undefined` when it breaks the rules: a
 * reference with a scheme stands on its own, any other is resolved against `from`.
 */
function redirectTarget(location: string, from: URL): URL | undefined {
	if (location === '' || !URL_CHARACTERS.test(location)) return undefined;
	if (!SCHEME.test(location) && !URL.canParse(location, from)) return undefined;
	const target = SCHEME.test(location) ? location : new URL(location, from).href;
	return isAllowedStreamUrl(target) ? new URL(target) : undefined;
}

/**
 * Whether `value` is one byte range, in order: `bytes=0-499`, `bytes=500-` or `bytes=-500`. At
 * most 15 digits each, so every bound is a safe integer.
 */
function isSingleByteRange(value: string): boolean {
	const [, start, end] = RANGE_PATTERN.exec(value) ?? [];
	if (start === undefined) return end !== undefined;
	return end === undefined || Number(start) <= Number(end);
}

/** Refuses with `reason`. */
function refuse(error: StreamRequestRefusal): StreamRequestResult {
	return { ok: false, error };
}

/**
 * Checks a request to the proxy against its rules and reads the file to fetch and the headers
 * to send. Every refusal names its reason and the status to answer with.
 */
export function parseStreamRequest(request: Request): StreamRequestResult {
	if (request.method !== 'GET') return refuse({ reason: 'method', status: 405 });
	const parameters = [...new URL(request.url).searchParams];
	const [parameter] = parameters;
	if (parameters.length !== 1 || parameter?.[0] !== 'url') {
		return refuse({ reason: 'parameters', status: 400 });
	}
	const url = parameter[1];
	if (!isAllowedStreamUrl(url)) return refuse({ reason: 'url', status: 400 });

	const headers: Record<string, string> = { ...PLAYBACK_HEADERS, 'Accept-Encoding': ENCODING };
	const range = request.headers.get('range');
	if (range !== null) {
		if (!isSingleByteRange(range)) return refuse({ reason: 'header', status: 400 });
		headers['Range'] = range;
	}
	return { ok: true, value: { url: new URL(url), headers } };
}

/**
 * The `Content-Type` passed back for the host's `value`: its media type, lowercased, and its
 * charset, if valid; `undefined` when the media type isn't.
 *
 * @example
 * contentType('Video/MP2T; charset="binary"'); // 'video/mp2t; charset=binary'
 */
function contentType(value: string): string | undefined {
	const [first = '', ...parameters] = value.split(';').map((part) => part.trim());
	const mediaType = first.toLowerCase();
	if (!MEDIA_TYPE.test(mediaType)) return undefined;
	const parameter = parameters.find((part) => part.toLowerCase().startsWith('charset='));
	const charset = parameter?.slice('charset='.length).replace(/^"+|"+$/g, '');
	return charset !== undefined && CHARSET.test(charset)
		? `${mediaType}; charset=${charset}`
		: mediaType;
}

/** The headers passed back to the page, each only when its value is valid. */
function passedHeaders(upstream: Headers): Headers {
	const headers = new Headers();
	const type = contentType(upstream.get('content-type') ?? '');
	if (type !== undefined) headers.set('content-type', type);
	for (const [name, pattern] of PASSED_HEADERS) {
		const value = upstream.get(name);
		if (value !== null && pattern.test(value)) headers.set(name, value);
	}
	return headers;
}

/**
 * Whether the page can use `answer`: a success or an error, never a redirect left unfollowed (a
 * `3xx` the network stack didn't treat as a redirect has no usable `Location`), never the whole
 * file (`200`) in answer to a range, which the page would take for the range, and never a body
 * encoded despite {@link ENCODING}.
 */
function isUsableAnswer(answer: Response, ranged: boolean): boolean {
	const { status } = answer;
	const encoding = answer.headers.get('content-encoding');
	if (encoding !== null && encoding.toLowerCase() !== ENCODING) return false;
	if (ranged && status === 200) return false;
	return (status >= 200 && status <= 299) || (status >= 400 && status <= 599);
}

/** An empty response with `status`. */
function emptyResponse(status: number): Response {
	return new Response(null, { status });
}

/**
 * Fetches `request` (already accepted) from its stream host, following up to
 * {@link MAX_REDIRECTS} redirects whose targets pass {@link isAllowedStreamUrl}, each asked anew
 * with the same headers. Answers `502` when a redirect is refused, or there are too many, and
 * `504` when a host doesn't answer in time.
 */
async function fetchFromHost(request: StreamRequest, fetchStream: StreamFetch): Promise<Response> {
	let url = request.url;
	for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
		const answer = await fetchStream(url, request.headers);
		if (answer.kind === 'timeout') return emptyResponse(504);
		if (answer.kind === 'response') return answer.response;
		const target = redirectTarget(answer.location, url);
		if (target === undefined) return emptyResponse(502);
		url = target;
	}
	return emptyResponse(502);
}

/**
 * Answers a request to the proxy: refuses it with its status if it breaks a rule, otherwise
 * fetches the file and streams it back with the allowed headers only, or answers `502` when the
 * host's answer is one the page can't use.
 */
export async function proxyStream(request: Request, fetchStream: StreamFetch): Promise<Response> {
	const parsed = parseStreamRequest(request);
	if (!parsed.ok) return emptyResponse(parsed.error.status);
	let upstream: Response;
	try {
		upstream = await fetchFromHost(parsed.value, fetchStream);
	} catch {
		// The host is unreachable: nobody reads the details.
		return emptyResponse(502);
	}
	if (!isUsableAnswer(upstream, 'Range' in parsed.value.headers)) {
		await upstream.body?.cancel();
		return emptyResponse(502);
	}
	const headers = passedHeaders(upstream.headers);
	if (NULL_BODY_STATUSES.has(upstream.status)) {
		await upstream.body?.cancel();
		return new Response(null, { status: upstream.status, headers });
	}
	return new Response(upstream.body, { status: upstream.status, headers });
}
