/**
 * Tests of the clock sampler: replies paired with their samples, unknown replies ignored, and a
 * fresh estimate on each join.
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

	it('starts afresh on reset, ignoring the replies of samples sent before', () => {
		let now = 1000;
		const sampler = new ClockSampler(() => now);
		const before = sampler.next();
		const late = sampler.next();
		now = 1100;
		// Sent at 1000, back at 1100: the room said 5050 at local 1050, an offset of 4000.
		sampler.reply(before, 5050);
		expect(sampler.roomTime()).toBe(5100);
		// The device slept for a minute that its local clock didn't count: the room is 60 000 ahead.
		sampler.reset();
		expect(sampler.roomTime()).toBeUndefined();
		sampler.reply(late, 5050);
		expect(sampler.roomTime()).toBeUndefined();
		const after = sampler.next();
		now = 1300;
		// Sent at 1100, back at 1300: the room said 65 200 at local 1200, an offset of 64 000.
		sampler.reply(after, 65_200);
		expect(sampler.roomTime()).toBe(65_300);
	});
});
