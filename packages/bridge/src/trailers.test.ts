/**
 * Tests of the trailer message's schema.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { clearTrailerDataMessageSchema } from './trailers.ts';

describe('clearTrailerDataMessageSchema', () => {
	it('accepts the message', () => {
		expect(v.is(clearTrailerDataMessageSchema, { type: 'clearTrailerData', version: 0 })).toBe(
			true
		);
	});

	it('refuses another version, another type or extra fields', () => {
		expect(v.is(clearTrailerDataMessageSchema, { type: 'clearTrailerData', version: 1 })).toBe(
			false
		);
		expect(v.is(clearTrailerDataMessageSchema, { type: 'deepLinksReady', version: 0 })).toBe(false);
		expect(
			v.is(clearTrailerDataMessageSchema, { type: 'clearTrailerData', version: 0, origin: 'x' })
		).toBe(false);
	});
});
