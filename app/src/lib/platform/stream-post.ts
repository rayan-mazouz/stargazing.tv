/**
 * The stream proxy's one `POST` (the rules' `post`, `@stargazing/stream-proxy`), as the page sends
 * it: Moviez's stream request, which its API checks by `Origin`, a header a page can't send and
 * Moviez's CORS answer refuses. The desktop shell's proxy reads it at the same path as every
 * other request, body included; the Android WebView never hands a request's body to the shell, so
 * there our plugin sends it (`postStream`) and the page builds the `Response` from its answer.
 * Outside the Android app (the desktop app, `just dev`) the page posts to the path. The downloads
 * worker, which can't reach the plugin, asks the page to send it (`download-worker-client.ts`). A
 * request the rule refuses gets the proxies' `400` without asking either shell.
 * @module
 */

import { STREAM_PROXY_RULES, wholeMatch } from '@stargazing/stream-proxy';
import * as v from 'valibot';
import { androidShellPlugin, type AndroidShellPlugin } from './android-plugin.ts';

const {
	post: POST,
	contentType: CONTENT_TYPE,
	relayedStatuses: RELAYED_STATUSES
} = STREAM_PROXY_RULES;

const BODY = wholeMatch(POST.body);

/**
 * The status of a request the rule refuses, and of an answer the plugin gave in a form it never
 * does.
 */
const { badRequest: BAD_REQUEST, badGateway: BAD_GATEWAY } = STREAM_PROXY_RULES.statuses;

/** Statuses whose response has no body (the `Response` constructor refuses one). */
const NULL_BODY_STATUSES: ReadonlySet<number> = new Set([204, 205]);

/** The `Content-Type` the proxies pass back: a media type, and a charset if the host gave one. */
const PASSED_CONTENT_TYPE = wholeMatch(
	`${CONTENT_TYPE.mediaType}(?:; charset=${CONTENT_TYPE.charset})?`
);

/**
 * The plugin's answer: a status the proxies relay or answer themselves, the host's `Content-Type`,
 * and its whole body in base64.
 */
const answerSchema = v.object({
	status: v.pipe(
		v.number(),
		v.integer(),
		v.check((status) => RELAYED_STATUSES.some(({ min, max }) => status >= min && status <= max))
	),
	contentType: v.optional(v.pipe(v.string(), v.regex(PASSED_CONTENT_TYPE))),
	body: v.pipe(v.string(), v.maxLength(Math.ceil(POST.maxResponseBytes / 3) * 4), v.base64())
});

/**
 * Whether `url`, `headerSet` and `body` are the rule's one `POST`: exactly its URL and set, and a
 * body holding one token, at most the rule's size in UTF-8.
 */
function isStreamPost(url: string, headerSet: string, body: string): boolean {
	if (url !== POST.url || headerSet !== POST.headerSet) return false;
	return new TextEncoder().encode(body).byteLength <= POST.maxBodyBytes && BODY.test(body);
}

/** The bytes `base64` encodes; the schema checked it is base64. */
function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
	return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

/** The `Response` the plugin's `answer` stands for, or a `502` for one it never gives. */
function responseOf(answer: unknown): Response {
	const parsed = v.safeParse(answerSchema, answer);
	if (!parsed.success) return new Response(null, { status: BAD_GATEWAY });
	const { status, contentType, body } = parsed.output;
	const headers: Record<string, string> =
		contentType === undefined ? {} : { 'content-type': contentType };
	return new Response(NULL_BODY_STATUSES.has(status) ? null : decodeBase64(body), {
		status,
		headers
	});
}

/**
 * Asks `plugin` to send the `POST`. Rejects as `fetch` does once `signal` aborts: the native
 * request can't be cancelled, and ends by itself within the proxy's timeouts.
 */
function postThroughPlugin(
	plugin: AndroidShellPlugin,
	request: { readonly url: string; readonly headerSet: string; readonly body: string },
	signal: AbortSignal
): Promise<Response> {
	return new Promise((resolve, reject) => {
		const abort = (): void => {
			reject(
				signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError')
			);
		};
		signal.addEventListener('abort', abort, { once: true });
		plugin.postStream(request).then(
			(answer) => {
				signal.removeEventListener('abort', abort);
				resolve(responseOf(answer));
			},
			() => {
				// The plugin never rejects it: a failure of the bridge itself.
				signal.removeEventListener('abort', abort);
				resolve(new Response(null, { status: BAD_GATEWAY }));
			}
		);
	});
}

/**
 * Sends the stream proxy's one `POST` of `body` to `url` with the playback headers of
 * `headerSet`, and answers what the proxy does: the host's status and `Content-Type` with its
 * whole answer, or the proxy's own refusal or failure. Anything but the rule's `POST` gets a
 * `400`, as the proxies would answer, without asking them.
 */
export async function postThroughStreamProxy(
	url: string,
	headerSet: string,
	body: string,
	signal: AbortSignal
): Promise<Response> {
	if (!isStreamPost(url, headerSet, body)) return new Response(null, { status: BAD_REQUEST });
	signal.throwIfAborted();
	const plugin = await androidShellPlugin();
	signal.throwIfAborted();
	if (plugin !== undefined)
		return postThroughPlugin(plugin.shell, { url, headerSet, body }, signal);
	const path = `${STREAM_PROXY_RULES.path}?url=${encodeURIComponent(url)}&headers=${headerSet}`;
	return fetch(path, {
		method: POST.method,
		headers: { 'Content-Type': POST.contentType },
		body,
		signal,
		credentials: 'omit'
	});
}
