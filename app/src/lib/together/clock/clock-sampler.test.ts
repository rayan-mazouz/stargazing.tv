/**
 * Tests of the clock sampler: replies paired with their samples, unknown replies ignored.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { ClockSampler } from './clock-sampler.ts';

describe('ClockSampler', () => {
	it('pairs each reply with its sample, and ignores others', () => {
		let now = 1000;
		const sampler = new ClockSampler(() => now);
		const id = sampler.next();
		now = 1100;
		sampler.reply(id + 1, 99_999);
		expect(sampler.roomTime()).toBeUndefined();
		// Sent at 1000, back at 1100: the room said 5050 at local 1050.
		sampler.reply(id, 5050);
		expect(sampler.roomTime()).toBe(5100);
		sampler.reply(id, 1);
		now = 2000;
		expect(sampler.roomTime()).toBe(6000);
	});
});
