/**
 * A bounded in-memory cache of TMDB's validated responses, by request key. Each entry lives for
 * the cache's time to live; past its limit of entries, the oldest entry written is evicted first.
 * Expired entries are dropped when read. Nothing is ever written to disk.
 * @module
 */

import type { Clock } from '#lib/clock.ts';

interface Entry<Value> {
	readonly value: Value;
	readonly expiresAt: number;
}

/** A bounded cache of values by key, each expiring after a fixed time. */
export class ResponseCache<Value> {
	readonly #entries = new Map<string, Entry<Value>>();
	readonly #maximumEntries: number;
	readonly #timeToLiveMs: number;
	readonly #clock: Clock;

	/**
	 * @param maximumEntries How many entries the cache holds at most (at least 1).
	 * @param timeToLiveMs How long an entry is served after it was written.
	 * @param clock The time entries expire by.
	 */
	constructor(maximumEntries: number, timeToLiveMs: number, clock: Clock) {
		this.#maximumEntries = Math.max(1, maximumEntries);
		this.#timeToLiveMs = timeToLiveMs;
		this.#clock = clock;
	}

	/** The value stored under `key`, or `undefined` when there is none or it has expired. */
	get(key: string): Value | undefined {
		const entry = this.#entries.get(key);
		if (entry === undefined) return undefined;
		if (this.#clock.now() < entry.expiresAt) return entry.value;
		this.#entries.delete(key);
		return undefined;
	}

	/** Stores `value` under `key`, as the newest entry, evicting the oldest ones past the limit. */
	set(key: string, value: Value): void {
		this.#entries.delete(key);
		this.#entries.set(key, { value, expiresAt: this.#clock.now() + this.#timeToLiveMs });
		for (const oldest of this.#entries.keys()) {
			if (this.#entries.size <= this.#maximumEntries) break;
			this.#entries.delete(oldest);
		}
	}

	/** How many entries the cache holds, expired ones not yet dropped included. */
	get size(): number {
		return this.#entries.size;
	}
}
