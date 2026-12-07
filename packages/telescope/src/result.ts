/**
 * How the library reports expected failures: as values, never as thrown
 * exceptions. Only bugs in the caller (an invalid TMDB id) throw.
 *
 * @module
 */

/** The outcome of a request: its value, or why it failed. */
export type Result<Value> =
	| { readonly ok: true; readonly value: Value }
	| { readonly ok: false; readonly error: TelescopeError };

/**
 * Why a request failed.
 *
 * - `network`: the request didn't reach the service (offline, DNS, TLS, CORS).
 * - `timeout`: no complete answer in time.
 * - `aborted`: the caller's `AbortSignal` fired.
 * - `notFound`: the service answered 404.
 * - `upstream`: the service answered with another error status (`status` says which).
 * - `invalidResponse`: the answer isn't in the shape the library knows; the
 *   service has changed and the library needs updating.
 */
export type TelescopeErrorKind =
	'network' | 'timeout' | 'aborted' | 'notFound' | 'upstream' | 'invalidResponse';

/** A failed request: its kind, a message for logs, and the HTTP status when there was one. */
export interface TelescopeError {
	readonly kind: TelescopeErrorKind;
	readonly message: string;
	readonly status?: number;
}

/** Wraps a value in a successful `Result`. */
export function success<Value>(value: Value): Result<Value> {
	return { ok: true, value };
}

/** Builds a failed `Result`. */
export function failure<Value>(
	kind: TelescopeErrorKind,
	message: string,
	status?: number
): Result<Value> {
	return { ok: false, error: status === undefined ? { kind, message } : { kind, message, status } };
}
