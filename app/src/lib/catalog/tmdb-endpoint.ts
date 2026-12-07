/**
 * One kind of request to TMDB, with everything the spec asks of a request: the response
 * validated by its schema, a bounded cache with its time to live, identical requests in flight
 * shared, one retry when the retry policy allows it, a time limit per attempt, and the caller's
 * `AbortSignal`. Each endpoint has its own cache, so every cache is typed by its schema's output.
 * @module
 */

import * as v from 'valibot';
import type { Clock } from '#lib/clock.ts';
import type { TmdbApiKey } from '#lib/configuration/public-configuration.ts';
import { failure, success } from '#lib/result.ts';
import type { CatalogResult } from './catalog-error.ts';
import { fetchAttempt } from './fetch-attempt.ts';
import { ResponseCache } from './response-cache.ts';
import { retryDelay } from './retry-policy.ts';
import { SharedRequests } from './shared-requests.ts';
import { requestKey, tmdbUrl, type TmdbRequest } from './tmdb-request.ts';

/** What every catalog operation is called with. */
export interface CatalogContext {
	/** The `fetch` to use: SvelteKit's in a `load` function, the global one elsewhere. */
	readonly fetch: typeof fetch;
	/** Aborts the operation: the navigation's signal in a `load` function. */
	readonly signal: AbortSignal;
}

/** What every endpoint shares: the API key and the clock its cache expires by. */
export interface TmdbConnection {
	readonly apiKey: TmdbApiKey;
	readonly clock: Clock;
}

/** How an endpoint caches its responses. */
export interface CachePolicy {
	/** How many responses the endpoint keeps at most. */
	readonly maximumEntries: number;
	/** How long a response is served from the cache. */
	readonly timeToLiveMs: number;
}

const ABORTED = failure({ kind: 'aborted' } as const);

/** Resolves after `milliseconds`, or as soon as `signal` aborts, with whether it waited fully. */
function wait(milliseconds: number, signal: AbortSignal): Promise<boolean> {
	return new Promise((resolve) => {
		if (signal.aborted) {
			resolve(false);
			return;
		}
		const stop = (): void => {
			clearTimeout(timer);
			resolve(false);
		};
		const timer = setTimeout(() => {
			signal.removeEventListener('abort', stop);
			resolve(true);
		}, milliseconds);
		signal.addEventListener('abort', stop, { once: true });
	});
}

/** Requests to TMDB whose responses `schema` validates into `Output`. */
export class TmdbEndpoint<Output> {
	readonly #connection: TmdbConnection;
	readonly #schema: v.GenericSchema<unknown, Output>;
	readonly #cache: ResponseCache<Output>;
	readonly #inFlight = new SharedRequests<CatalogResult<Output>>();

	constructor(
		connection: TmdbConnection,
		schema: v.GenericSchema<unknown, Output>,
		cachePolicy: CachePolicy
	) {
		this.#connection = connection;
		this.#schema = schema;
		this.#cache = new ResponseCache(
			cachePolicy.maximumEntries,
			cachePolicy.timeToLiveMs,
			connection.clock
		);
	}

	/**
	 * Gets `request`'s validated response: from the cache while it is fresh, else from the request
	 * already in flight for it, else from TMDB.
	 *
	 * @returns The response, or the {@link CatalogError} that stopped it (`aborted` once
	 * `context.signal` aborts). Failures aren't cached.
	 */
	async get(request: TmdbRequest, context: CatalogContext): Promise<CatalogResult<Output>> {
		if (context.signal.aborted) return ABORTED;
		const key = requestKey(request);
		const cached = this.#cache.get(key);
		if (cached !== undefined) return success(cached);
		return this.#inFlight.run(
			key,
			(signal) => this.#load(key, request, context.fetch, signal),
			context.signal,
			ABORTED
		);
	}

	async #load(
		key: string,
		request: TmdbRequest,
		fetchFunction: typeof fetch,
		signal: AbortSignal
	): Promise<CatalogResult<Output>> {
		const url = tmdbUrl(request, this.#connection.apiKey);
		let attempt = await fetchAttempt(url, fetchFunction, signal);
		if (!attempt.ok) {
			const delay = retryDelay(attempt.error, this.#connection.clock.now());
			if (delay === undefined || !(await wait(delay, signal))) return failure(attempt.error.error);
			attempt = await fetchAttempt(url, fetchFunction, signal);
			if (!attempt.ok) return failure(attempt.error.error);
		}
		const parsed = v.safeParse(this.#schema, attempt.value);
		if (!parsed.success) return failure({ kind: 'invalidResponse' });
		this.#cache.set(key, parsed.output);
		return success(parsed.output);
	}
}
