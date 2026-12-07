/**
 * When a failed request to TMDB is tried again: once, after a short wait, and only when it may
 * succeed the second time: the network failed, or TMDB answered `502`, `503` or `429`. A
 * `Retry-After` header sets the wait, unless it asks for longer than {@link MAXIMUM_RETRY_DELAY_MS},
 * in which case the request fails at once rather than leaving the user waiting.
 * @module
 */

import type { AttemptFailure } from './fetch-attempt.ts';

/** The wait before the retry, when the response doesn't say how long to wait. */
export const RETRY_DELAY_MS = 1_000;

/** The longest wait the retry accepts from a `Retry-After` header. */
export const MAXIMUM_RETRY_DELAY_MS = 5_000;

/** An HTTP date in the one form servers must send (IMF-fixdate, RFC 9110). */
const HTTP_DATE = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/;

const RETRIED_STATUSES: ReadonlySet<number> = new Set([502, 503]);

/**
 * The wait in milliseconds that a `Retry-After` header asks for: a number of seconds, or an HTTP
 * date in IMF-fixdate form (counted from `now`, in milliseconds since the Unix epoch). A date in the past asks for no
 * wait.
 *
 * @returns The wait, or `undefined` when the header is neither form.
 *
 * @example
 * retryAfterDelay('3', now); // 3000
 * retryAfterDelay('Wed, 21 Oct 2026 07:28:00 GMT', Date.UTC(2026, 9, 21, 7, 27, 58)); // 2000
 */
export function retryAfterDelay(header: string, now: number): number | undefined {
	const text = header.trim();
	if (/^\d+$/.test(text)) return Number(text) * 1_000;
	if (!HTTP_DATE.test(text)) return undefined;
	const date = Date.parse(text);
	if (Number.isNaN(date)) return undefined;
	return Math.max(0, date - now);
}

/**
 * Whether the request that failed with `failure` is tried again, and after how long.
 *
 * @param now The current time, in milliseconds since the Unix epoch, for a `Retry-After` date.
 * @returns The wait before the retry in milliseconds, or `undefined` when it isn't retried.
 */
export function retryDelay(failure: AttemptFailure, now: number): number | undefined {
	const { error } = failure;
	const retried =
		error.kind === 'network' ||
		error.kind === 'rateLimited' ||
		(error.kind === 'upstream' && RETRIED_STATUSES.has(error.status));
	if (!retried) return undefined;
	if (failure.retryAfter === undefined) return RETRY_DELAY_MS;
	const asked = retryAfterDelay(failure.retryAfter, now) ?? RETRY_DELAY_MS;
	return asked <= MAXIMUM_RETRY_DELAY_MS ? asked : undefined;
}
