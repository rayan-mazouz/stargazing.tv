/**
 * How a `load` function turns a catalog failure into SvelteKit's error page: the HTTP-like status
 * SvelteKit needs, and the catalog error's kind, which the error page turns into its message and
 * its retry action. Nothing from TMDB reaches the page's text.
 * @module
 */

import { error } from '@sveltejs/kit';
import type { CatalogError, CatalogResult } from '#lib/catalog/catalog-error.ts';

/** The status of the error page for `failure`. */
export function errorStatus(failure: CatalogError): number {
	switch (failure.kind) {
		case 'notFound':
			return 404;
		case 'rateLimited':
			return 429;
		case 'network':
		case 'timeout':
		case 'aborted':
			return 503;
		case 'invalidResponse':
		case 'upstream':
			return 502;
		default: {
			const unknownKind: never = failure;
			return unknownKind;
		}
	}
}

/**
 * The value of `result`, or the error page for its failure.
 *
 * @throws SvelteKit's `HttpError` when `result` failed, as `load` functions do.
 */
export function pageValue<Value>(result: CatalogResult<Value>): Value {
	if (result.ok) return result.value;
	error(errorStatus(result.error), result.error.kind, { catalogError: result.error });
}
