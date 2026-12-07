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
 * or by a timeout: one for the host's answer to each request, one for a body that stops arriving.
 * The request is written apart from `net` (`openRequest`), so these rules run in unit tests.
 * @module
 */

import { Readable } from 'node:stream';
import type { ClientRequestConstructorOptions, IncomingMessage, Session } from 'electron';
import { NULL_BODY_STATUSES, type HostAnswer, type StreamFetch } from './stream-proxy.ts';

/**
 * How long a host may take to answer each request (each hop of a redirect included) with its
 * status. DNS, the connection, TLS and a busy host's first byte fit well within it on a slow
 * connection, and a stalled host's connection is freed soon after the page gave up on it (hls.js
 * waits 10 s for a segment's first byte), before its retries use up the host's connections.
 */
export const RESPONSE_TIMEOUT_MS = 15_000;

/**
 * How long a body may receive nothing while the page reads it. A slow connection still brings a
 * segment's bytes every few seconds, so this long a silence means the host stalled. Time the page
 * spends not reading doesn't count.
 */
export const BODY_IDLE_TIMEOUT_MS = 30_000;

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
		listener: (statusCode: number, method: string, redirectUrl: string) => void
	): unknown;
	on(event: 'error', listener: (error: Error) => void): unknown;
	on(event: 'abort', listener: () => void): unknown;
	abort(): void;
	end(): void;
}

/** Opens a request to a host for `url` with exactly `headers`, not yet sent. */
export type OpenHostRequest = (url: URL, headers: Readonly<Record<string, string>>) => HostRequest;

/** The options of `net.request` for `url` with `headers`, through `session`. */
export function streamRequestOptions(
	session: Session,
	url: URL,
	headers: Readonly<Record<string, string>>
): ClientRequestConstructorOptions {
	return {
		session,
		method: 'GET',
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
 * The body of `message` as a web stream, read only as fast as it is consumed. Errors when the
 * host sends nothing for {@link BODY_IDLE_TIMEOUT_MS} while the page reads, or when the message
 * closes before its end, and then aborts `request`; cancelling it aborts `request`.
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
		}, BODY_IDLE_TIMEOUT_MS);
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
 * `net.request` with {@link streamRequestOptions}. A host that sends neither a response nor a
 * redirect within {@link RESPONSE_TIMEOUT_MS} is answered `timeout`, its request aborted.
 */
export function createStreamFetch(openRequest: OpenHostRequest): StreamFetch {
	return (url, headers) =>
		new Promise<HostAnswer>((resolve, reject) => {
			const request = openRequest(url, headers);
			const timer = setTimeout(() => {
				resolve({ kind: 'timeout' });
				request.abort();
			}, RESPONSE_TIMEOUT_MS);
			const answer = (value: HostAnswer): void => {
				clearTimeout(timer);
				resolve(value);
			};
			const fail = (error: Error): void => {
				clearTimeout(timer);
				reject(error);
			};
			request.on('redirect', (_status, _method, location) => {
				answer({ kind: 'redirect', location });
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
			request.end();
		});
}
