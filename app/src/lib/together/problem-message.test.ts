/**
 * Tests of when the backend's allowances come back: the next midnight UTC.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { nextAllowanceReset } from './problem-message.ts';

describe('nextAllowanceReset', () => {
	it('is the next midnight UTC, whatever the time of day', () => {
		expect(nextAllowanceReset(Date.parse('2026-12-09T13:45:00Z'))).toBe(
			Date.parse('2026-12-10T00:00:00Z')
		);
		expect(nextAllowanceReset(Date.parse('2026-12-31T23:59:59Z'))).toBe(
			Date.parse('2027-01-01T00:00:00Z')
		);
		expect(nextAllowanceReset(Date.parse('2026-12-09T00:00:00Z'))).toBe(
			Date.parse('2026-12-10T00:00:00Z')
		);
	});
});
