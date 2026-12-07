/**
 * Tests of the trailer message's schema.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { trailerClosedMessageSchema } from './trailers.ts';

describe('trailerClosedMessageSchema', () => {
	it('accepts the message', () => {
		expect(v.is(trailerClosedMessageSchema, { type: 'trailerClosed', version: 0 })).toBe(true);
	});

	it('refuses another version, another type or extra fields', () => {
		expect(v.is(trailerClosedMessageSchema, { type: 'trailerClosed', version: 1 })).toBe(false);
		expect(v.is(trailerClosedMessageSchema, { type: 'deepLinksReady', version: 0 })).toBe(false);
		expect(
			v.is(trailerClosedMessageSchema, { type: 'trailerClosed', version: 0, origin: 'x' })
		).toBe(false);
	});
});
