/**
 * The stream proxy's requests to stream hosts, through Electron's `net.request` on a session that
 * keeps no cookies, cache or storage. Not `session.fetch`: it runs its requests in CORS mode, so
 * with telescope's `Origin` a host that sends no CORS headers fails, and with
 * `redirect: 'manual'` it rejects instead of returning the redirect. `net.request` sends a
 * no-CORS request with exactly the headers given, and reports each redirect without following
 * it, so the proxy checks every target and asks it anew with the same headers (Chromium would
 * otherwise send `Origin: null` after a redirect to another origin).
 * @module
 */

import { Readable } from 'node:stream';
import { net, type ClientRequest, type IncomingMessage, type Session } from 'electron';
import { NULL_BODY_STATUSES, type HostAnswer, type StreamFetch } from './stream-proxy.ts';

/** The statuses a `Response` can carry. */
const MIN_STATUS = 200;
const MAX_STATUS = 599;

/** The headers of `message`, as `Headers` (a repeated header joined, as `fetch` does). */
function headersOf(message: IncomingMessage): Headers {
	const headers = new Headers();
	for (const [name, value] of Object.entries(message.headers)) {
		for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item);
	}
	return headers;
}

/**
 * The body of `message` as a web stream, read only as fast as it is consumed. Cancelling it
 * aborts `request`.
 */
function bodyOf(message: Readable, request: ClientRequest): ReadableStream<Uint8Array> {
	let finished = false;
	return new ReadableStream<Uint8Array>({
		start(controller) {
			const fail = (error: Error): void => {
				if (finished) return;
				finished = true;
				controller.error(error);
			};
			message.on('data', (chunk: unknown) => {
				if (finished || !(chunk instanceof Uint8Array)) return;
				controller.enqueue(new Uint8Array(chunk));
				if ((controller.desiredSize ?? 0) <= 0) message.pause();
			});
			message.on('end', () => {
				if (finished) return;
				finished = true;
				controller.close();
			});
			message.on('error', fail);
			message.on('aborted', () => {
				fail(new Error('the stream host request was aborted'));
			});
		},
		pull() {
			message.resume();
		},
		cancel() {
			finished = true;
			request.abort();
		}
	});
}

/**
 * The response `message` brings, its body streamed from `request`. Throws when `message` can't
 * be a `Response` (a status outside 200 to 599, a header `Headers` refuses).
 */
function responseOf(message: IncomingMessage, request: ClientRequest): Response {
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

/** Creates the proxy's {@link StreamFetch}, asking hosts through `session`. */
export function createStreamFetch(session: Session): StreamFetch {
	return (url, headers, signal) =>
		new Promise<HostAnswer>((resolve, reject) => {
			if (signal.aborted) {
				reject(new Error('the page gave up on the request'));
				return;
			}
			const request = net.request({
				session,
				method: 'GET',
				url: url.href,
				headers: { ...headers },
				credentials: 'omit',
				cache: 'no-store',
				redirect: 'manual',
				// The `Referer` header is sent as telescope gives it, whatever the target's origin.
				referrerPolicy: 'unsafe-url'
			});
			const abort = (): void => {
				request.abort();
			};
			const settle = (): void => {
				signal.removeEventListener('abort', abort);
			};
			signal.addEventListener('abort', abort, { once: true });
			request.on('redirect', (_status, _method, location) => {
				// Not following the redirect cancels this request: its target is asked anew.
				settle();
				resolve({ kind: 'redirect', location });
				request.abort();
			});
			request.on('response', (message) => {
				let response: Response;
				try {
					response = responseOf(message, request);
				} catch (error) {
					settle();
					reject(error instanceof Error ? error : new Error('unreadable stream host response'));
					request.abort();
					return;
				}
				if (response.body === null) {
					settle();
					request.abort();
				} else {
					// The page may still give up while the body streams: the abort listener stays until
					// the body ends.
					message.on('end', settle);
					message.on('error', settle);
					message.on('aborted', settle);
				}
				resolve({ kind: 'response', response });
			});
			request.on('error', (error) => {
				settle();
				reject(error);
			});
			request.on('abort', () => {
				settle();
				reject(new Error('the stream host request was aborted'));
			});
			request.end();
		});
}
