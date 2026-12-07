/**
 * Tests of the retry policy: which failures are retried, and after how long.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { AttemptFailure } from './fetch-attempt.ts';
import { retryAfterDelay, retryDelay } from './retry-policy.ts';

const now = Date.UTC(2026, 9, 21, 7, 27, 58);

describe('retryAfterDelay', () => {
	it.each([
		['3', 3000],
		[' 0 ', 0],
		['Wed, 21 Oct 2026 07:28:00 GMT', 2000],
		['Wed, 21 Oct 2026 07:27:00 GMT', 0],
		['soon', undefined],
		['-1', undefined],
		['2026-10-21T07:28:00Z', undefined]
	])('%j asks for %j ms', (header, delay) => {
		expect(retryAfterDelay(header, now)).toBe(delay);
	});
});

describe('retryDelay', () => {
	it.each<[string, AttemptFailure, number | undefined]>([
		['a network failure, after 1 s', { error: { kind: 'network' } }, 1000],
		['a 502, after 1 s', { error: { kind: 'upstream', status: 502 } }, 1000],
		[
			'a 503, after its Retry-After',
			{ error: { kind: 'upstream', status: 503 }, retryAfter: '4' },
			4000
		],
		['a 429 without Retry-After, after 1 s', { error: { kind: 'rateLimited' } }, 1000],
		['a 429, after its Retry-After', { error: { kind: 'rateLimited' }, retryAfter: '5' }, 5000],
		[
			'a 429 asking for too long: not',
			{ error: { kind: 'rateLimited' }, retryAfter: '6' },
			undefined
		],
		[
			'a 429 with an unreadable Retry-After, after 1 s',
			{ error: { kind: 'rateLimited' }, retryAfter: 'x' },
			1000
		],
		['a 500: not', { error: { kind: 'upstream', status: 500 } }, undefined],
		['a 504: not', { error: { kind: 'upstream', status: 504 } }, undefined],
		['a timeout: not', { error: { kind: 'timeout' } }, undefined],
		['a 404: not', { error: { kind: 'notFound' } }, undefined],
		['an invalid response: not', { error: { kind: 'invalidResponse' } }, undefined]
	])('retries %s', (_case, failure, delay) => {
		expect(retryDelay(failure, now)).toBe(delay);
	});
});
