/**
 * Tests of the response cache: expiry and eviction of the oldest entries.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { Clock } from '#lib/clock.ts';
import { ResponseCache } from './response-cache.ts';

function manualClock(): Clock & { time: number } {
	const clock = { time: 0, now: () => clock.time };
	return clock;
}

describe('ResponseCache', () => {
	it('serves an entry until its time to live has passed', () => {
		const clock = manualClock();
		const cache = new ResponseCache<string>(10, 1000, clock);
		cache.set('a', 'A');
		clock.time = 999;
		expect(cache.get('a')).toBe('A');
		clock.time = 1000;
		expect(cache.get('a')).toBeUndefined();
		expect(cache.size).toBe(0);
	});

	it('evicts the oldest entries written past its limit', () => {
		const cache = new ResponseCache<string>(2, 1000, manualClock());
		cache.set('a', 'A');
		cache.set('b', 'B');
		cache.set('c', 'C');
		expect([cache.get('a'), cache.get('b'), cache.get('c')]).toEqual([undefined, 'B', 'C']);
	});

	it('counts a rewritten entry as the newest', () => {
		const cache = new ResponseCache<string>(2, 1000, manualClock());
		cache.set('a', 'A');
		cache.set('b', 'B');
		cache.set('a', 'A2');
		cache.set('c', 'C');
		expect([cache.get('a'), cache.get('b'), cache.get('c')]).toEqual(['A2', undefined, 'C']);
	});

	it('restarts the time to live of a rewritten entry', () => {
		const clock = manualClock();
		const cache = new ResponseCache<string>(2, 1000, clock);
		cache.set('a', 'A');
		clock.time = 900;
		cache.set('a', 'A2');
		clock.time = 1500;
		expect(cache.get('a')).toBe('A2');
	});
});
