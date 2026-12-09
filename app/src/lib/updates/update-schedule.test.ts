/**
 * Tests of when the app checks for updates, on a fake clock: at start, then 6 hours after each
 * check ends, until stopped.
 * @module
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scheduleUpdateChecks, UPDATE_CHECK_INTERVAL_MS } from './update-schedule.ts';

const HOUR = 60 * 60 * 1000;

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('scheduleUpdateChecks', () => {
	it('checks at start, then every 6 hours', async () => {
		const check = vi.fn(() => Promise.resolve());
		const stop = scheduleUpdateChecks(check);
		await vi.advanceTimersByTimeAsync(0);
		expect(check).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(6 * HOUR - 1);
		expect(check).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(check).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(12 * HOUR);
		expect(check).toHaveBeenCalledTimes(4);
		stop();
	});

	it('counts each interval from the end of the previous check', async () => {
		const check = vi.fn(
			() =>
				new Promise<void>((resolve) => {
					setTimeout(resolve, HOUR);
				})
		);
		const stop = scheduleUpdateChecks(check);
		await vi.advanceTimersByTimeAsync(HOUR + 6 * HOUR - 1);
		expect(check).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(check).toHaveBeenCalledTimes(2);
		stop();
	});

	it('checks no more once stopped, even when stopped during a check', async () => {
		let finish: (() => void) | undefined;
		const check = vi.fn(
			() =>
				new Promise<void>((resolve) => {
					finish = resolve;
				})
		);
		const stop = scheduleUpdateChecks(check);
		stop();
		finish?.();
		await vi.advanceTimersByTimeAsync(10 * UPDATE_CHECK_INTERVAL_MS);
		expect(check).toHaveBeenCalledTimes(1);
	});

	it('waits 6 hours between checks', () => {
		expect(UPDATE_CHECK_INTERVAL_MS).toBe(21_600_000);
	});
});
