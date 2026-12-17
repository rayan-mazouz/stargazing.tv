/**
 * The stream proxy, at `app://stargazing/stream?url=…&headers=…`. Stream hosts serve their
 * playlists and segments only to requests carrying the playback headers telescope declares for
 * them (`PLAYBACK_HEADERS`: an `Origin` and a `Referer` per set of hosts, and MegaPlay's
 * `X-Requested-With`; none for Castle's, whose hosts serve anyone but change domains), which a
 * page can't set.
 * The player asks this same-origin URL instead, naming the file and its set, and the main process
 * fetches the file natively with that set's headers, so the content security policy allows no
 * stream host.
 *
 * The rules (`AGENTS.md`, Streams), read from `@stargazing/stream-proxy`, which Android's proxy is
 * held to as well: only `GET`, with an optional single `Range`; the query holds `url` and
 * `headers`, each once, nothing else: an `https:` URL whose host is a public domain name, never
 * an IP address, written with URL characters only (no repair of a malformed one), and the name of
 * one of telescope's header sets; the page never chooses a header: the proxy sends that set's
 * playback headers, the range and `Accept-Encoding: identity`, nothing else,
 * and refuses a compressed body; no cookies or credentials; the body streamed through, never
 * buffered; and only the status, `Content-Type`, `Content-Length`, `Content-Range` and
 * `Accept-Ranges` passed back, each only when its value is valid. Redirects are followed here,
 * each target checked by the same rules and asked with the same headers. A host that doesn't
 * answer in time is a `504`.
 *
 * One exception to `GET` (the owner's decision): Moviez's stream request, a `POST` its API checks
 * by `Origin`, which a page can't send and Moviez's CORS answer refuses. The proxy forwards that
 * one request (the rules' `post`): exactly its URL, its header set and a body holding one token;
 * anything else posted is a `400`. Its answer is small JSON, read whole up to a size cap, and only
 * its status and `Content-Type` pass back; a redirect is never followed.
 * @module
 */

import { STREAM_PROXY_RULES as RULES, wholeMatch } from '@stargazing/stream-proxy';
import { isAllowedStreamUrl } from '@stargazing/stream-proxy/stream-url';
import {
	PLAYBACK_HEADER_SETS,
	PLAYBACK_HEADERS,
	type PlaybackHeaderSet
} from '@stargazing/telescope';

/** The path of the proxy under the app's origin. */
export const STREAM_PROXY_PATH = RULES.path;

/** Statuses whose response has no body (the `Response` constructor refuses one). */
export const NULL_BODY_STATUSES: ReadonlySet<number> = new Set([204, 205, 304]);

const URL_CHARACTERS = wholeMatch(RULES.url.characters);
const SCHEME = wholeMatch(RULES.url.scheme);
const RANGE = wholeMatch(RULES.range.pattern);
const MEDIA_TYPE = wholeMatch(RULES.contentType.mediaType);
const CHARSET = wholeMatch(RULES.contentType.charset);
const PASSED_HEADERS: ReadonlyMap<string, RegExp> = new Map(
	Object.entries(RULES.passedHeaders).map(([name, pattern]) => [name, wholeMatch(pattern)])
);
const POST = RULES.post;
const POST_BODY = wholeMatch(POST.body);

/** A request the proxy accepted: the file to fetch and the headers to send for it. */
export interface StreamRequest {
	/** The file's URL. */
	readonly url: URL;
	/**
	 * The headers sent to the stream host: the playback headers of the set the page named,
	 * `Accept-Encoding`, and the range, if any.
	 */
	readonly headers: Readonly<Record<string, string>>;
}

/** The one `POST` the proxy accepted: its URL, the headers to send, and the page's body. */
export interface StreamPostRequest extends StreamRequest {
	readonly body: string;
}

/** Why a request was refused, with the status it is answered with. */
export interface StreamRequestRefusal {
	readonly reason: 'method' | 'parameters' | 'url' | 'headerSet' | 'header' | 'body';
	readonly status: number;
}

/** A refused request. */
interface Refused {
	readonly ok: false;
	readonly error: StreamRequestRefusal;
}

/** The result of {@link parseStreamRequest}. */
export type StreamRequestResult = { readonly ok: true; readonly value: StreamRequest } | Refused;

/** The result of {@link parseStreamPost}. */
export type StreamPostResult = { readonly ok: true; readonly value: StreamPostRequest } | Refused;

/** What a request's query names, once checked. */
type QueryResult =
	| {
			readonly ok: true;
			readonly value: { readonly url: string; readonly headerSet: PlaybackHeaderSet };
	  }
	| Refused;

/**
 * What a stream host answered one request with: a response, a redirect not yet followed, or
 * nothing in time.
 */
export type HostAnswer =
	| { readonly kind: 'response'; readonly response: Response }
	| {
			readonly kind: 'redirect';
			/** The `Location` header, as the host wrote it. */
			readonly location: string;
	  }
	| { readonly kind: 'timeout' };

/**
 * Asks a stream host for `url` with exactly `headers`, without credentials, cache or redirects:
 * a redirect is answered as such, unfollowed. With a `body`, the request is the rules' `POST` of
 * it; without, a `GET`. Rejects when the host can't be reached. The page
 * gives up on a request by cancelling the response's body, which releases the host's request;
 * a host that answers too slowly is answered `timeout`. In the app, `net.request` of a session
 * that keeps nothing (`stream-host.ts`); in tests, a fake.
 */
export type StreamFetch = (
	url: URL,
	headers: Readonly<Record<string, string>>,
	body?: string
) => Promise<HostAnswer>;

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
	const [, start, end] = RANGE.exec(value) ?? [];
	if (start === undefined) return end !== undefined;
	return end === undefined || Number(start) <= Number(end);
}

/** Refuses with `reason`. */
function refuse(error: StreamRequestRefusal): Refused {
	return { ok: false, error };
}

/**
 * Reads the query of a request to the proxy: exactly the file's URL, which the URL rules accept,
 * and the name of one of telescope's header sets, each once.
 */
function readQuery(request: Request): QueryResult {
	const { badRequest } = RULES.statuses;
	const parameters = new URL(request.url).searchParams;
	const names = [...parameters.keys()];
	const expected = [RULES.queryParameter, RULES.headerSetParameter];
	if (names.length !== expected.length || !expected.every((name) => names.includes(name))) {
		return refuse({ reason: 'parameters', status: badRequest });
	}
	const url = parameters.get(RULES.queryParameter) ?? '';
	if (!isAllowedStreamUrl(url)) return refuse({ reason: 'url', status: badRequest });
	const name = parameters.get(RULES.headerSetParameter);
	const headerSet = PLAYBACK_HEADER_SETS.find((set) => set === name);
	if (headerSet === undefined) return refuse({ reason: 'headerSet', status: badRequest });
	return { ok: true, value: { url, headerSet } };
}

/**
 * Checks a `GET` to the proxy against its rules and reads the file to fetch and the headers to
 * send. Every refusal names its reason and the status to answer with; any other method is a
 * `405` (the one `POST` is {@link parseStreamPost}'s).
 */
export function parseStreamRequest(request: Request): StreamRequestResult {
	const { methodNotAllowed, badRequest } = RULES.statuses;
	if (request.method !== RULES.method)
		return refuse({ reason: 'method', status: methodNotAllowed });
	const query = readQuery(request);
	if (!query.ok) return query;
	const { url, headerSet } = query.value;

	const headers: Record<string, string> = {
		...PLAYBACK_HEADERS[headerSet],
		'Accept-Encoding': RULES.encoding
	};
	const range = request.headers.get(RULES.range.header);
	if (range !== null) {
		if (!isSingleByteRange(range)) return refuse({ reason: 'header', status: badRequest });
		headers[RULES.range.header] = range;
	}
	return { ok: true, value: { url: new URL(url), headers } };
}

/**
 * The whole of `body`, or `undefined` when it holds more than `maxBytes` or fails to arrive. No
 * body is an empty one.
 */
async function readBounded(
	body: ReadableStream<Uint8Array> | null,
	maxBytes: number
): Promise<Uint8Array<ArrayBuffer> | undefined> {
	if (body === null) return new Uint8Array(0);
	const reader = body.getReader();
	const chunks: Uint8Array[] = [];
	let length = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			length += value.byteLength;
			if (length > maxBytes) {
				await reader.cancel();
				return undefined;
			}
			chunks.push(value);
		}
	} catch {
		// A body that failed to arrive (a host that stalled) is as unusable as a long one.
		return undefined;
	}
	const whole = new Uint8Array(length);
	let offset = 0;
	for (const chunk of chunks) {
		whole.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return whole;
}

/**
 * Checks a `POST` to the proxy against the rules' one `post`: its query names exactly that URL
 * and header set, and its body, read up to its size cap, is that one token. The page's headers
 * are ignored: the proxy sends the set's playback headers, `Accept-Encoding` and the rules'
 * `Content-Type`. Every refusal is a `400`.
 */
export async function parseStreamPost(request: Request): Promise<StreamPostResult> {
	const { badRequest } = RULES.statuses;
	const query = readQuery(request);
	if (!query.ok) return query;
	const { url, headerSet } = query.value;
	if (url !== POST.url) return refuse({ reason: 'url', status: badRequest });
	if (headerSet !== POST.headerSet) return refuse({ reason: 'headerSet', status: badRequest });
	const bytes = await readBounded(request.body, POST.maxBodyBytes);
	// Bytes that aren't UTF-8 decode to replacement characters, which the body's pattern refuses.
	const body = bytes === undefined ? undefined : new TextDecoder().decode(bytes);
	if (body === undefined || !POST_BODY.test(body)) {
		return refuse({ reason: 'body', status: badRequest });
	}
	const headers = {
		...PLAYBACK_HEADERS[headerSet],
		'Accept-Encoding': RULES.encoding,
		'Content-Type': POST.contentType
	};
	return { ok: true, value: { url: new URL(url), headers, body } };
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

/** The `Content-Type` passed back to the page, when the host's is valid. */
function passedContentType(upstream: Headers): Headers {
	const headers = new Headers();
	const type = contentType(upstream.get('content-type') ?? '');
	if (type !== undefined) headers.set('content-type', type);
	return headers;
}

/** The headers passed back to the page, each only when its value is valid. */
function passedHeaders(upstream: Headers): Headers {
	const headers = passedContentType(upstream);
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
 * encoded despite the encoding asked.
 */
function isUsableAnswer(answer: Response, ranged: boolean): boolean {
	const { status } = answer;
	const encoding = answer.headers.get('content-encoding');
	if (encoding !== null && encoding.toLowerCase() !== RULES.encoding) return false;
	if (ranged && status === 200) return false;
	return RULES.relayedStatuses.some(({ min, max }) => status >= min && status <= max);
}

/** An empty response with `status`. */
function emptyResponse(status: number): Response {
	return new Response(null, { status });
}

/**
 * Fetches `request` (already accepted) from its stream host, following up to the rules' number
 * of redirects whose targets pass {@link isAllowedStreamUrl}, each asked anew with the same
 * headers. Answers `502` when a redirect is refused, or there are too many, and `504` when a host
 * doesn't answer in time.
 */
async function fetchFromHost(request: StreamRequest, fetchStream: StreamFetch): Promise<Response> {
	const { badGateway, gatewayTimeout } = RULES.statuses;
	let url = request.url;
	for (let redirects = 0; redirects <= RULES.redirects.max; redirects++) {
		const answer = await fetchStream(url, request.headers);
		if (answer.kind === 'timeout') return emptyResponse(gatewayTimeout);
		if (answer.kind === 'response') return answer.response;
		const target = redirectTarget(answer.location, url);
		if (target === undefined) return emptyResponse(badGateway);
		url = target;
	}
	return emptyResponse(badGateway);
}

/**
 * Answers the one `POST`: refuses it with its status if it breaks the rules' `post`, otherwise
 * sends it once, never following a redirect (it would carry the body elsewhere, or turn into a
 * `GET`), and passes back the host's status and `Content-Type` with its whole answer, or `502`
 * when that answer is one the page can't use or longer than the rules' cap.
 */
async function proxyStreamPost(request: Request, fetchStream: StreamFetch): Promise<Response> {
	const { badGateway, gatewayTimeout } = RULES.statuses;
	const parsed = await parseStreamPost(request);
	if (!parsed.ok) return emptyResponse(parsed.error.status);
	let answer: HostAnswer;
	try {
		answer = await fetchStream(parsed.value.url, parsed.value.headers, parsed.value.body);
	} catch {
		// The host is unreachable: nobody reads the details.
		return emptyResponse(badGateway);
	}
	if (answer.kind === 'timeout') return emptyResponse(gatewayTimeout);
	if (answer.kind === 'redirect') return emptyResponse(badGateway);
	const upstream = answer.response;
	if (!isUsableAnswer(upstream, false)) {
		await upstream.body?.cancel();
		return emptyResponse(badGateway);
	}
	const body = await readBounded(upstream.body, POST.maxResponseBytes);
	if (body === undefined) return emptyResponse(badGateway);
	const { status } = upstream;
	const headers = passedContentType(upstream.headers);
	return new Response(NULL_BODY_STATUSES.has(status) ? null : body, { status, headers });
}

/**
 * Answers a request to the proxy: refuses it with its status if it breaks a rule, otherwise
 * fetches the file and streams it back with the allowed headers only, or answers `502` when the
 * host's answer is one the page can't use. The one `POST` follows its own rules.
 */
export async function proxyStream(request: Request, fetchStream: StreamFetch): Promise<Response> {
	if (request.method === POST.method) return proxyStreamPost(request, fetchStream);
	const parsed = parseStreamRequest(request);
	if (!parsed.ok) return emptyResponse(parsed.error.status);
	let upstream: Response;
	try {
		upstream = await fetchFromHost(parsed.value, fetchStream);
	} catch {
		// The host is unreachable: nobody reads the details.
		return emptyResponse(RULES.statuses.badGateway);
	}
	if (!isUsableAnswer(upstream, RULES.range.header in parsed.value.headers)) {
		await upstream.body?.cancel();
		return emptyResponse(RULES.statuses.badGateway);
	}
	const headers = passedHeaders(upstream.headers);
	if (NULL_BODY_STATUSES.has(upstream.status)) {
		await upstream.body?.cancel();
		return new Response(null, { status: upstream.status, headers });
	}
	return new Response(upstream.body, { status: upstream.status, headers });
}
