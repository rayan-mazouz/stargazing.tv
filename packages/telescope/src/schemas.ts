/**
 * Shared pieces of the Valibot schemas that validate what comes from outside the library: `https:`
 * URLs, JSON text, and a short description of why a value failed its schema. Every reply is `unknown` until a
 * schema validates it.
 *
 * @module
 */
import * as v from 'valibot';

/**
 * Resolves `value` against `base` and returns it as an absolute `https:` URL,
 * or `undefined` when it isn't one. Every URL the library hands out passes
 * through here, so callers never receive another scheme.
 */
export function toHttpsUrl(value: unknown, base?: string): string | undefined {
	if (typeof value !== 'string') return undefined;
	try {
		const url = new URL(value, base);
		return url.protocol === 'https:' ? url.href : undefined;
	} catch {
		return undefined;
	}
}

/** An absolute `https:` URL, normalized by `toHttpsUrl`. */
export const HttpsUrlSchema = v.pipe(
	v.unknown(),
	v.transform((value) => toHttpsUrl(value)),
	v.string('expected an https: URL')
);

/** An optional `https:` URL, best effort: a missing or unusable one is `undefined`. */
export const OptionalHttpsUrlSchema = v.optional(
	v.pipe(
		v.unknown(),
		v.transform((value) => toHttpsUrl(value))
	)
);

/** The first issue of a failed validation, with where it happened, for error messages. */
export function describeIssues(
	issues: readonly [v.BaseIssue<unknown>, ...v.BaseIssue<unknown>[]]
): string {
	const [first] = issues;
	const path = v.getDotPath(first);
	return (path === null ? first.message : `${first.message} at ${path}`).slice(0, 200);
}

/**
 * `text` parsed as JSON, still unvalidated, or `undefined` when it isn't JSON: the schema that
 * validates it then refuses it.
 */
export function parseJson(text: string): unknown {
	try {
		const value: unknown = JSON.parse(text);
		return value;
	} catch {
		return undefined;
	}
}
