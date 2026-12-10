/**
 * Tests of the clock offset estimator: one sample's offset, the median of the shortest round
 * trips, the samples kept, and faulty samples.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { ClockOffset, KEPT_SAMPLES, sampleOffset } from './clock-offset.ts';

describe('sampleOffset', () => {
	it('takes the reply as made halfway through the round trip', () => {
		// Sent at 1000, back at 1100: the room said 5050 at local 1050.
		expect(sampleOffset({ sentAt: 1000, receivedAt: 1100, roomTime: 5050 })).toBe(4000);
	});
});

describe('ClockOffset', () => {
	it('knows nothing before a sample', () => {
		const clock = new ClockOffset();
		expect(clock.offset).toBeUndefined();
		expect(clock.roomTime(1000)).toBeUndefined();
	});

	it('uses the median of the five shortest round trips', () => {
		const clock = new ClockOffset();
		// Round trips 20, 40, 60, 80, 100 with offsets 4000, 4010, 3990, 4020, 3980; a slow
		// sample (1000 ms) with a wild offset is left out.
		clock.add({ sentAt: 0, receivedAt: 1000, roomTime: 9500 });
		clock.add({ sentAt: 0, receivedAt: 20, roomTime: 4010 });
		clock.add({ sentAt: 0, receivedAt: 40, roomTime: 4030 });
		clock.add({ sentAt: 0, receivedAt: 60, roomTime: 4020 });
		clock.add({ sentAt: 0, receivedAt: 80, roomTime: 4060 });
		clock.add({ sentAt: 0, receivedAt: 100, roomTime: 4030 });
		expect(clock.offset).toBe(4000);
		expect(clock.roomTime(10_000)).toBe(14_000);
	});

	it('takes the mean of the middle two of an even count', () => {
		const clock = new ClockOffset();
		clock.add({ sentAt: 0, receivedAt: 10, roomTime: 105 });
		clock.add({ sentAt: 0, receivedAt: 10, roomTime: 125 });
		expect(clock.offset).toBe(110);
	});

	it(`considers the latest ${String(KEPT_SAMPLES)} samples only`, () => {
		const clock = new ClockOffset();
		clock.add({ sentAt: 0, receivedAt: 2, roomTime: 1001 });
		for (let index = 0; index < KEPT_SAMPLES; index++) {
			clock.add({ sentAt: 0, receivedAt: 50, roomTime: 2025 });
		}
		expect(clock.offset).toBe(2000);
	});

	it('ignores a sample whose reply came before it left', () => {
		const clock = new ClockOffset();
		clock.add({ sentAt: 100, receivedAt: 50, roomTime: 1 });
		expect(clock.offset).toBeUndefined();
	});
});
