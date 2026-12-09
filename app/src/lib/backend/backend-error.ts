/**
 * The ways a call to our backend can fail, as values (AGENTS.md, Data): what the room client and
 * the interface tell apart. A spent Worker allowance can't be told from a network failure (its
 * answer has no CORS headers), so both read as `network`.
 * @module
 */

import type { Result } from '#lib/result.ts';

/** Why a call to the backend failed. */
export type BackendError =
	/** The caller aborted it: nothing to show. */
	| { readonly kind: 'aborted' }
	/** No answer: offline, or the backend unreachable (its daily allowance spent included). */
	| { readonly kind: 'network' }
	/** No answer in time. */
	| { readonly kind: 'timeout' }
	/** This network created too many rooms lately. */
	| { readonly kind: 'rateLimited'; readonly retryAfterSeconds: number | undefined }
	/** Room creation is switched off for now. */
	| { readonly kind: 'creationDisabled' }
	/** The day's capacity is spent: rooms work again at midnight UTC. */
	| { readonly kind: 'capacityExhausted' }
	/** An answer our schemas refuse. */
	| { readonly kind: 'invalidResponse' }
	/** Another error. */
	| { readonly kind: 'upstream'; readonly status: number };

/** The result of a call to the backend. */
export type BackendResult<Value> = Result<Value, BackendError>;
