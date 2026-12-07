/**
 * The ways a catalog request can fail, as a discriminated union on `kind`. Every operation of
 * the catalog client returns them as values ({@link CatalogResult}), never as exceptions; each
 * kind has its own message in the interface, with a retry action where {@link canRetry} says
 * retrying makes sense.
 * @module
 */

import type { Result } from '#lib/result.ts';

/** Why a catalog request failed. */
export type CatalogError =
	/** The caller aborted it (it left the screen, or a newer request replaced it): nothing to show. */
	| { readonly kind: 'aborted' }
	/** The request never got a response: offline, DNS, TLS, a connection reset, CORS. */
	| { readonly kind: 'network' }
	/** No complete response within the request's time limit. */
	| { readonly kind: 'timeout' }
	/** TMDB has no such resource, or the title isn't shown yet (nothing unaired is). */
	| { readonly kind: 'notFound' }
	/** TMDB answered with something our schemas refuse. */
	| { readonly kind: 'invalidResponse' }
	/** TMDB asked us to slow down (`429`), for longer than we wait to retry. */
	| { readonly kind: 'rateLimited' }
	/** TMDB answered with another error status. */
	| { readonly kind: 'upstream'; readonly status: number };

/** The result of a catalog operation: its value, or a {@link CatalogError}. */
export type CatalogResult<Value> = Result<Value, CatalogError>;

/**
 * Whether trying the same request again later may succeed, so the interface offers a retry
 * action: yes for network failures, timeouts, rate limiting and TMDB's server errors; no for a
 * missing title, an invalid response (it would be the same) or a client error (`4xx`).
 */
export function canRetry(error: CatalogError): boolean {
	switch (error.kind) {
		case 'network':
		case 'timeout':
		case 'rateLimited':
			return true;
		case 'aborted':
		case 'notFound':
		case 'invalidResponse':
			return false;
		case 'upstream':
			return error.status >= 500;
		default: {
			const unknownKind: never = error;
			return unknownKind;
		}
	}
}
