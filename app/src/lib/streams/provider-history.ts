/**
 * Which providers have been failing lately, so a provider that is down doesn't hold the start of
 * playback back for its whole timeout (see `stream-choice.ts`). Kept in memory for the session:
 * after a restart, every provider gets a fresh chance.
 * @module
 */

import type { FailureStatus } from '@stargazing/telescope';

/** How many lookups in a row must fail before a provider stops holding the start back. */
export const UNRELIABLE_AFTER_FAILED_LOOKUPS = 2;

/** What a lookup said of a provider: it served a stream, or why not. */
export type LookupOutcome = 'available' | FailureStatus;

/** Whether `outcome` means the provider itself failed, rather than answering. */
function isFailure(outcome: LookupOutcome): boolean {
	switch (outcome) {
		case 'failed':
		case 'blocked':
		case 'outdated':
			return true;
		case 'available':
		case 'notFound':
		case 'unreleased':
			return false;
		default: {
			const unhandled: never = outcome;
			throw new Error(`Unhandled lookup outcome: ${String(unhandled)}`);
		}
	}
}

/** The recent lookups of each provider. */
export class ProviderHistory {
	readonly #failuresInARow = new Map<string, number>();

	/** Records what a lookup said of `provider`. */
	record(provider: string, outcome: LookupOutcome): void {
		const failures = isFailure(outcome) ? (this.#failuresInARow.get(provider) ?? 0) + 1 : 0;
		this.#failuresInARow.set(provider, failures);
	}

	/** Whether `provider`'s last {@link UNRELIABLE_AFTER_FAILED_LOOKUPS} lookups all failed. */
	isUnreliable(provider: string): boolean {
		return (this.#failuresInARow.get(provider) ?? 0) >= UNRELIABLE_AFTER_FAILED_LOOKUPS;
	}
}
