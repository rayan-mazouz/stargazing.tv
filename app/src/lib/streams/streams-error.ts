/**
 * Why the streams module has nothing to give: the errors of its lookups, each a value the player
 * turns into its own message and, where it makes sense, a retry.
 * @module
 */

import type { TelescopeError } from '@stargazing/telescope';

/**
 * Why a lookup failed.
 *
 * Asking a service: `network` (unreachable), `timeout`, `upstream` (an error status),
 * `invalidResponse` (an answer of an unknown shape), `aborted` (the caller gave up).
 *
 * Finding a stream to play, once every provider answered: `notFound` (no provider has the title),
 * `notAired` (the providers that answered only had placeholders: the title isn't out),
 * `unsupported` (streams exist, but this device can decode none of them), `unavailable` (the
 * providers failed: usually temporary), `playbackFailed` (every playable stream was tried and
 * failed to play).
 */
export interface StreamsError {
	readonly kind:
		| 'network'
		| 'timeout'
		| 'upstream'
		| 'invalidResponse'
		| 'aborted'
		| 'notFound'
		| 'notAired'
		| 'unsupported'
		| 'unavailable'
		| 'playbackFailed';
}

/** The streams error of a failed telescope request. */
export function streamsErrorOf(error: TelescopeError): StreamsError {
	switch (error.kind) {
		case 'network':
		case 'timeout':
		case 'aborted':
		case 'upstream':
		case 'invalidResponse':
			return { kind: error.kind };
		case 'notFound':
			// The services answer 404 only for a path they don't serve: they changed.
			return { kind: 'upstream' };
		default: {
			const unhandled: never = error.kind;
			throw new Error(`Unhandled telescope error: ${String(unhandled)}`);
		}
	}
}
