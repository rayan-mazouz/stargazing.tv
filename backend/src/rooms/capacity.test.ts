/**
 * Tests of telling a spent Durable Objects allowance apart from other failures.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isCapacityExhausted } from './capacity.ts';

describe('isCapacityExhausted', () => {
	it("recognizes each allowance's error, and nothing else", () => {
		for (const message of [
			'Exceeded allowed volume of requests in Durable Objects free tier.',
			'Exceeded allowed rows read in Durable Objects free tier.',
			'Error: Exceeded allowed duration in Durable Objects free tier.'
		]) {
			expect(isCapacityExhausted(new Error(message)), message).toBe(true);
		}
		expect(isCapacityExhausted(new Error('Network connection lost.'))).toBe(false);
		expect(isCapacityExhausted('in Durable Objects free tier')).toBe(false);
	});
});
