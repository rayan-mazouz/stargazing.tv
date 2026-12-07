/**
 * The shape of an operation that can fail in an expected way: a value on success, an error on
 * failure, never an exception. The catalog client, the streams module, the backend client, the
 * platform bridge and the backup module all return their results this way, each with its own
 * union of errors; exceptions are left for bugs (see AGENTS.md, Data).
 *
 * @example
 * const result = await catalog.movie(id, context);
 * if (!result.ok) return showError(result.error);
 * show(result.value);
 * @module
 */

/** A successful result, holding its value. */
export interface Success<Value> {
	readonly ok: true;
	readonly value: Value;
}

/** A failed result, holding its error. */
export interface Failure<Error> {
	readonly ok: false;
	readonly error: Error;
}

/** The result of an operation: its value, or the error that stopped it. */
export type Result<Value, Error> = Success<Value> | Failure<Error>;

/** Wraps `value` in a successful result. */
export function success<Value>(value: Value): Success<Value> {
	return { ok: true, value };
}

/** Wraps `error` in a failed result. */
export function failure<Error>(error: Error): Failure<Error> {
	return { ok: false, error };
}
