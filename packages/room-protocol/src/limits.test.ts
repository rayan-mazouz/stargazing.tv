/**
 * Tests of the message size limit, measured in bytes of UTF-8.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isWithinMessageLimit, MAX_MESSAGE_BYTES } from './limits.ts';

describe('isWithinMessageLimit', () => {
	it('counts bytes of UTF-8, not characters', () => {
		expect(isWithinMessageLimit('a'.repeat(MAX_MESSAGE_BYTES))).toBe(true);
		expect(isWithinMessageLimit('a'.repeat(MAX_MESSAGE_BYTES + 1))).toBe(false);
		expect(isWithinMessageLimit('é'.repeat(MAX_MESSAGE_BYTES / 2))).toBe(true);
		expect(isWithinMessageLimit('é'.repeat(MAX_MESSAGE_BYTES / 2 + 1))).toBe(false);
		expect(isWithinMessageLimit('€'.repeat(Math.floor(MAX_MESSAGE_BYTES / 3) + 1))).toBe(false);
	});
});
