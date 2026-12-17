/**
 * The stream proxy's requests to stream hosts, through Electron's `net.request` on a session that
 * keeps no cookies, cache or storage. Not `session.fetch`: it runs its requests in CORS mode, so
 * with telescope's `Origin` a host that sends no CORS headers fails, and with
 * `redirect: 'manual'` it rejects instead of returning the redirect. `net.request` sends a
 * no-CORS request with exactly the headers given, and reports each redirect without following
 * it, so the proxy checks every target and asks it anew with the same headers (Chromium would
 * otherwise send `Origin: null` after a redirect to another origin).
 *
 * Electron never aborts the `request.signal` `protocol.handle` gives, so a request is released
 * only by its own end, by the page cancelling the body (Electron cancels the response's stream),
 * or by a timeout: one for the host's answer to each request, one for a body that stops arriving
 * (`@stargazing/stream-proxy`'s rules). Chromium reports as redirects exactly the statuses the
 * rules follow, with a `Location`; the proxy reads that header as the host wrote it, never the
 * URL Chromium resolved from it.
 * The request is written apart from `net` (`openRequest`), so these rules run in unit tests.
 * @module
 */

import { Readable } from 'node:stream';
import { STREAM_PROXY_RULES } from '@stargazing/stream-proxy';
import type { ClientRequestConstructorOptions, IncomingMessage, Session } from 'electron';
import { NULL_BODY_STATUSES, type HostAnswer, type StreamFetch } from './stream-proxy.ts';

const { responseMs, bodyIdleMs } = STREAM_PROXY_RULES.timeouts;

/** The statuses a `Response` can carry. */
const MIN_STATUS = 200;
const MAX_STATUS = 599;

/** What the proxy reads of a host's response: Electron's `IncomingMessage`. */
type HostMessage = Pick<IncomingMessage, 'statusCode' | 'headers'>;

/** What the proxy uses of a request to a host: Electron's `ClientRequest`. */
export interface HostRequest {
	on(event: 'response', listener: (message: HostMessage) => void): unknown;
	on(
		event: 'redirect',
		listener: (
			statusCode: number,
			method: string,
			redirectUrl: string,
			responseHeaders: Readonly<Record<string, readonly string[]>>
		) => void
	): unknown;
	on(event: 'error', listener: (error: Error) => void): unknown;
	on(event: 'abort', listener: () => void): unknown;
	abort(): void;
	/** Sends the request, with `body` if there is one. */
	end(body?: string): void;
}

/**
 * Opens a request to a host for `url` with exactly `headers` and `method` (`GET`, or the rules'
 * one `POST`), not yet sent.
 */
export type OpenHostRequest = (
	url: URL,
	headers: Readonly<Record<string, string>>,
	method: string
) => HostRequest;

/** The options of `net.request` for `url` with `headers` and `method`, through `session`. */
export function streamRequestOptions(
	session: Session,
	url: URL,
	headers: Readonly<Record<string, string>>,
	method: string
): ClientRequestConstructorOptions {
	return {
		session,
		method,
		url: url.href,
		headers: { ...headers },
		credentials: 'omit',
		cache: 'no-store',
		redirect: 'manual',
		// The `Referer` header is sent as telescope gives it, whatever the target's origin.
		referrerPolicy: 'unsafe-url'
	};
}

/** The headers of `message`, as `Headers` (a repeated header joined, as `fetch` does). */
function headersOf(message: HostMessage): Headers {
	const headers = new Headers();
	for (const [name, value] of Object.entries(message.headers)) {
		for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item);
	}
	return headers;
}

/**
 * The `Location` a redirect's `headers` carry as the host sent it, when there is exactly one.
 * Not the `redirectUrl` Electron reports: Chromium resolves it with its own parser, which repairs
 * what the proxy's rules refuse (a space, a non-ASCII character, `https:host`).
 */
function locationOf(headers: Readonly<Record<string, readonly string[]>>): string | undefined {
	const values = Object.entries(headers)
		.filter(([name]) => name.toLowerCase() === 'location')
		.flatMap(([, value]) => value);
	return values.length === 1 ? values[0] : undefined;
}

/**
 * The body of `message` as a web stream, read only as fast as it is consumed. Errors when the
 * host sends nothing for the rules' body idle timeout while the page reads (time the page spends
 * not reading doesn't count), or when the message closes before its end, and then aborts
 * `request`; cancelling it aborts `request`.
 */
function bodyOf(message: Readable, request: HostRequest): ReadableStream<Uint8Array> {
	let finished = false;
	let idleTimer: ReturnType<typeof setTimeout> | undefined;
	const stopWaiting = (): void => {
		clearTimeout(idleTimer);
		idleTimer = undefined;
	};
	/** Marks the body finished, its timer cleared; `false` when it already was. */
	const finish = (): boolean => {
		if (finished) return false;
		finished = true;
		stopWaiting();
		return true;
	};
	const fail = (controller: ReadableStreamDefaultController<Uint8Array>, error: Error): void => {
		if (!finish()) return;
		controller.error(error);
		request.abort();
	};
	const waitForData = (controller: ReadableStreamDefaultController<Uint8Array>): void => {
		stopWaiting();
		idleTimer = setTimeout(() => {
			fail(controller, new Error('the stream host sent nothing for too long'));
		}, bodyIdleMs);
	};
	return new ReadableStream<Uint8Array>({
		start(controller) {
			message.on('data', (chunk: unknown) => {
				if (finished || !(chunk instanceof Uint8Array)) return;
				controller.enqueue(new Uint8Array(chunk));
				if ((controller.desiredSize ?? 0) > 0) {
					waitForData(controller);
					return;
				}
				// Nothing is awaited from the host until the page asks for more (`pull`).
				stopWaiting();
				message.pause();
			});
			message.on('end', () => {
				if (finish()) controller.close();
			});
			message.on('error', (error: Error) => {
				fail(controller, error);
			});
			// Aborting the request destroys the message without an error: it closes, never ending.
			message.on('close', () => {
				fail(controller, new Error('the stream host response closed before its end'));
			});
		},
		pull(controller) {
			if (finished) return;
			message.resume();
			waitForData(controller);
		},
		cancel() {
			finish();
			request.abort();
		}
	});
}

/**
 * The response `message` brings, its body streamed from `request`. Throws when `message` can't
 * be a `Response` (a status outside 200 to 599, a header `Headers` refuses).
 */
function responseOf(message: HostMessage, request: HostRequest): Response {
	const status = message.statusCode;
	if (status < MIN_STATUS || status > MAX_STATUS) {
		throw new RangeError(`the stream host answered the status ${String(status)}`);
	}
	const headers = headersOf(message);
	if (NULL_BODY_STATUSES.has(status)) return new Response(null, { status, headers });
	// Electron's typings leave it out, but a response's message is a Node.js readable stream.
	if (!(message instanceof Readable)) throw new TypeError('the response body is not a stream');
	return new Response(bodyOf(message, request), { status, headers });
}

/**
 * Creates the proxy's {@link StreamFetch}, asking hosts through `openRequest`: in the app,
 * `net.request` with {@link streamRequestOptions}. A request with a body is the rules' one `POST`
 * (Electron sends it whole, with its `Content-Length`). A host that sends neither a response nor
 * a redirect within the rules' response timeout is answered `timeout`, its request aborted.
 */
export function createStreamFetch(openRequest: OpenHostRequest): StreamFetch {
	return (url, headers, body) =>
		new Promise<HostAnswer>((resolve, reject) => {
			const method =
				body === undefined ? STREAM_PROXY_RULES.method : STREAM_PROXY_RULES.post.method;
			const request = openRequest(url, headers, method);
			const timer = setTimeout(() => {
				resolve({ kind: 'timeout' });
				request.abort();
			}, responseMs);
			const answer = (value: HostAnswer): void => {
				clearTimeout(timer);
				resolve(value);
			};
			const fail = (error: Error): void => {
				clearTimeout(timer);
				reject(error);
			};
			request.on('redirect', (_status, _method, _redirectUrl, responseHeaders) => {
				const location = locationOf(responseHeaders);
				if (location === undefined) fail(new Error('a redirect without one Location'));
				else answer({ kind: 'redirect', location });
				// Not following the redirect cancels this request: its target is asked anew.
				request.abort();
			});
			request.on('response', (message) => {
				let response: Response;
				try {
					response = responseOf(message, request);
				} catch (error) {
					fail(error instanceof Error ? error : new Error('unreadable stream host response'));
					request.abort();
					return;
				}
				if (response.body === null) request.abort();
				answer({ kind: 'response', response });
			});
			request.on('error', fail);
			request.on('abort', () => {
				fail(new Error('the stream host request was aborted'));
			});
			request.end(body);
		});
}
