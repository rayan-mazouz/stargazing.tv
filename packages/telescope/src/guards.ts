/**
 * Small runtime checks for JSON that comes from outside the library. Every
 * reply is `unknown` until these narrow it.
 *
 * @module
 */

/** True for a plain JSON object (not `null`, not an array). */
export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True for a non-empty string. */
export function isNonEmptyString(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0;
}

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
