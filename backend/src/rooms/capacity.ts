/**
 * Telling a spent free allowance apart from other failures: once a day's Durable Objects
 * allowance (requests, duration, rows read or written) is spent, every call to a Durable Object
 * throws an error saying so ("Exceeded allowed volume of requests in Durable Objects free tier.")
 * until midnight UTC. The Worker then answers `capacityExhausted` itself.
 * @module
 */

/** Whether `error` says the Durable Objects' free allowance for the day is spent. */
export function isCapacityExhausted(error: unknown): boolean {
	return error instanceof Error && /in Durable Objects free tier/iu.test(error.message);
}
