/**
 * Tests of holding the window's close until the page is ready, never longer than its limit.
 * @module
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSE_WAIT_MS, CloseHold } from './close-hold.ts';

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

function hold() {
	const calls: string[] = [];
	const closeHold = new CloseHold({
		notifyPage: () => calls.push('notify'),
		close: () => calls.push('close')
	});
	return { closeHold, calls };
}

describe('CloseHold', () => {
	it('holds the first close, tells the page, and closes once it is ready', () => {
		const { closeHold, calls } = hold();
		expect(closeHold.closeRequested()).toBe(true);
		expect(calls).toEqual(['notify']);
		closeHold.pageReady();
		expect(calls).toEqual(['notify', 'close']);
		// The real close goes through.
		expect(closeHold.closeRequested()).toBe(false);
	});

	it('tells the page once, however often the user asks to close', () => {
		const { closeHold, calls } = hold();
		closeHold.closeRequested();
		expect(closeHold.closeRequested()).toBe(true);
		expect(calls).toEqual(['notify']);
	});

	it('closes after its limit when the page never answers', () => {
		const { closeHold, calls } = hold();
		closeHold.closeRequested();
		vi.advanceTimersByTime(CLOSE_WAIT_MS - 1);
		expect(calls).toEqual(['notify']);
		vi.advanceTimersByTime(1);
		expect(calls).toEqual(['notify', 'close']);
		closeHold.pageReady();
		expect(calls).toEqual(['notify', 'close']);
	});

	it('ignores a page ready before any close', () => {
		const { closeHold, calls } = hold();
		closeHold.pageReady();
		expect(calls).toEqual([]);
	});
});
