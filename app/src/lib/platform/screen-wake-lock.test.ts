/**
 * Tests of the screen wake lock: asked for while visible, asked again on coming back, and always
 * released.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { keepScreenAwake, type WakeLockEnvironment } from './screen-wake-lock.ts';

/** A fake wake lock sentinel, released by the system or by the page. */
class FakeSentinel extends EventTarget {
	released = false;
	readonly type = 'screen';
	onrelease = null;
	release(): Promise<void> {
		this.released = true;
		return Promise.resolve();
	}
}

/** A fake page whose wake lock hands out sentinels when asked, and whose visibility changes. */
function fakePage(): {
	environment: WakeLockEnvironment;
	sentinels: FakeSentinel[];
	setVisibility: (state: DocumentVisibilityState) => void;
	listeners: () => number;
} {
	const sentinels: FakeSentinel[] = [];
	const listeners = new Set<() => void>();
	let visibilityState: DocumentVisibilityState = 'visible';
	const environment: WakeLockEnvironment = {
		wakeLock: {
			request: () => {
				const sentinel = new FakeSentinel();
				sentinels.push(sentinel);
				return Promise.resolve(sentinel);
			}
		},
		document: {
			get visibilityState() {
				return visibilityState;
			},
			addEventListener: (_type, listener) => {
				listeners.add(listener);
			},
			removeEventListener: (_type, listener) => {
				listeners.delete(listener);
			}
		}
	};
	return {
		environment,
		sentinels,
		setVisibility(state) {
			visibilityState = state;
			for (const listener of listeners) listener();
		},
		listeners: () => listeners.size
	};
}

/** Lets the wake lock's promises settle. */
function settle(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('keepScreenAwake', () => {
	it('asks again when the page comes back, and releases on stop', async () => {
		const page = fakePage();
		const stop = keepScreenAwake(page.environment);
		await settle();
		expect(page.sentinels).toHaveLength(1);

		// The system releases the lock while the page is hidden.
		page.setVisibility('hidden');
		const first = page.sentinels[0];
		await first?.release();
		page.setVisibility('visible');
		await settle();
		expect(page.sentinels).toHaveLength(2);

		stop();
		expect(page.sentinels[1]?.released).toBe(true);
		expect(page.listeners()).toBe(0);
	});

	it('releases a lock granted after stopping', async () => {
		const page = fakePage();
		const stop = keepScreenAwake(page.environment);
		stop();
		await settle();
		expect(page.sentinels.map((sentinel) => sentinel.released)).toEqual([true]);
	});

	it('does nothing where the API is missing', () => {
		const page = fakePage();
		const stop = keepScreenAwake({ ...page.environment, wakeLock: undefined });
		stop();
		expect(page.sentinels).toHaveLength(0);
	});
});
