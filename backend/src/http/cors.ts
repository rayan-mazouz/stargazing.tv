/**
 * CORS: only the apps' origins (`app://stargazing`, `https://localhost`), only the methods each
 * route uses, and only the `Content-Type` header. A request from any other origin gets no CORS
 * headers, and the routes refuse it.
 * @module
 */

/** How long a browser may keep a preflight's answer: Chromium keeps it two hours at most. */
const PREFLIGHT_MAX_AGE_SECONDS = 7200;

/** The CORS headers of a response to `origin`: none unless it is allowed. */
export function corsHeaders(origin: string | null, allowedOrigins: ReadonlySet<string>): Headers {
	const headers = new Headers({ Vary: 'Origin' });
	if (origin !== null && allowedOrigins.has(origin)) {
		headers.set('Access-Control-Allow-Origin', origin);
	}
	return headers;
}

/** The headers answering a preflight for a route taking `methods`. */
export function preflightHeaders(origin: string, methods: readonly string[]): Headers {
	return new Headers({
		Vary: 'Origin',
		'Access-Control-Allow-Origin': origin,
		'Access-Control-Allow-Methods': methods.join(', '),
		'Access-Control-Allow-Headers': 'Content-Type',
		'Access-Control-Max-Age': String(PREFLIGHT_MAX_AGE_SECONDS),
		'Cache-Control': 'no-store'
	});
}
