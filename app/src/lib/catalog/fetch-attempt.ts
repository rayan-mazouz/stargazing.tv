/**
 * One attempt at a request to TMDB: the fetch, under its time limit and the caller's signal, and
 * the reading of its JSON body. Every way it can fail becomes a {@link AttemptFailure}, with the
 * `Retry-After` header the retry policy may honour; it never throws.
 * @module
 */

import { failure, success, type Result } from '#lib/result.ts';
import type { CatalogError } from './catalog-error.ts';

/**
 * How long one attempt may take, response and body included. TMDB answers in well under a second;
 * ten seconds leaves room for a slow mobile network without leaving the user waiting on a dead
 * connection.
 */
export const REQUEST_TIMEOUT_MS = 10_000;

/** Why an attempt failed, and the `Retry-After` header that came with the response, if any. */
export interface AttemptFailure {
	readonly error: CatalogError;
	readonly retryAfter?: string | undefined;
}

/** The error a response's status stands for, for a status that isn't a success. */
export function errorForStatus(status: number): CatalogError {
	if (status === 404) return { kind: 'notFound' };
	if (status === 429) return { kind: 'rateLimited' };
	return { kind: 'upstream', status };
}

/**
 * Fetches `url` with `fetchFunction` and reads its JSON body, giving up after
 * {@link REQUEST_TIMEOUT_MS} or when `signal` aborts. The request carries no credentials and no
 * referrer.
 *
 * @returns The parsed body on a `2xx` response, or why the attempt failed: `network` (the fetch
 * failed or `signal` aborted), `timeout`, `invalidResponse` (a body that isn't JSON), or the
 * error of the status.
 */
export async function fetchAttempt(
	url: URL,
	fetchFunction: typeof fetch,
	signal: AbortSignal
): Promise<Result<unknown, AttemptFailure>> {
	const controller = new AbortController();
	const abort = (): void => {
		controller.abort();
	};
	signal.addEventListener('abort', abort);
	const deadline = { passed: false };
	const timer = setTimeout(() => {
		deadline.passed = true;
		controller.abort();
	}, REQUEST_TIMEOUT_MS);
	try {
		if (signal.aborted) return failure({ error: { kind: 'network' } });
		let response: Response;
		try {
			response = await fetchFunction(url, {
				signal: controller.signal,
				credentials: 'omit',
				referrerPolicy: 'no-referrer'
			});
		} catch {
			// fetch rejects only on a network failure or an abort; neither has more to tell.
			return failure({ error: deadline.passed ? { kind: 'timeout' } : { kind: 'network' } });
		}
		if (!response.ok) {
			await response.body?.cancel().catch(() => undefined);
			return failure({
				error: errorForStatus(response.status),
				retryAfter: response.headers.get('Retry-After') ?? undefined
			});
		}
		try {
			const body: unknown = await response.json();
			return success(body);
		} catch {
			if (deadline.passed) return failure({ error: { kind: 'timeout' } });
			return failure({
				error: controller.signal.aborted ? { kind: 'network' } : { kind: 'invalidResponse' }
			});
		}
	} finally {
		clearTimeout(timer);
		signal.removeEventListener('abort', abort);
	}
}
