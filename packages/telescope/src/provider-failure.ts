/**
 * The failure statuses of a provider report, and the result every step of a provider check
 * returns, so a failure travels as a value up to the single place (`checkProvider` in
 * `streams.ts`) that turns it into a report.
 *
 * @module
 */

/**
 * Why a provider has no stream to play. See `ProviderReport` for what each
 * status means.
 */
export type FailureStatus = 'notFound' | 'unreleased' | 'failed' | 'blocked' | 'outdated';

/** A step of a provider check failed for a known reason: the status and reason of its report. */
export interface ProviderFailure {
	readonly ok: false;
	readonly status: FailureStatus;
	readonly reason: string;
}

/**
 * The outcome of one step of a provider check: its value, or the failure that ends the check.
 * Requests that reject (network errors, aborts) still reject: `checkProvider` catches them.
 */
export type ProviderResult<Value> = { readonly ok: true; readonly value: Value } | ProviderFailure;

/** Builds the failure of a provider check step. */
export function providerFailure(status: FailureStatus, reason: string): ProviderFailure {
	return { ok: false, status, reason };
}
