/**
 * Tests of shared requests in flight: joining, each caller's own abort, and aborting the shared
 * operation once every caller has left.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { SharedRequests } from './shared-requests.ts';

/** An operation the test settles by hand, recording the signal it was started with. */
function deferred(): {
	start: (signal: AbortSignal) => Promise<string>;
	resolve: (value: string) => void;
	signals: AbortSignal[];
} {
	const signals: AbortSignal[] = [];
	let resolve: (value: string) => void = () => undefined;
	return {
		start: (signal) => {
			signals.push(signal);
			return new Promise((resolvePromise) => {
				resolve = resolvePromise;
			});
		},
		resolve: (value) => {
			resolve(value);
		},
		signals
	};
}

describe('SharedRequests', () => {
	it('runs one operation for callers of the same key', async () => {
		const shared = new SharedRequests<string>();
		const operation = deferred();
		const first = shared.run('a', operation.start, new AbortController().signal, 'aborted');
		const second = shared.run('a', operation.start, new AbortController().signal, 'aborted');
		operation.resolve('A');
		expect(await Promise.all([first, second])).toEqual(['A', 'A']);
		expect(operation.signals).toHaveLength(1);
		expect(shared.size).toBe(0);
	});

	it('runs separate operations for separate keys', () => {
		const shared = new SharedRequests<string>();
		const operation = deferred();
		void shared.run('a', operation.start, new AbortController().signal, 'aborted');
		void shared.run('b', operation.start, new AbortController().signal, 'aborted');
		expect(operation.signals).toHaveLength(2);
	});

	it('resolves an aborting caller at once, and keeps the operation for the others', async () => {
		const shared = new SharedRequests<string>();
		const operation = deferred();
		const leaving = new AbortController();
		const first = shared.run('a', operation.start, leaving.signal, 'aborted');
		const second = shared.run('a', operation.start, new AbortController().signal, 'aborted');
		leaving.abort();
		expect(await first).toBe('aborted');
		expect(operation.signals[0]?.aborted).toBe(false);
		operation.resolve('A');
		expect(await second).toBe('A');
	});

	it('aborts the operation once every caller has left, and starts afresh after', async () => {
		const shared = new SharedRequests<string>();
		const operation = deferred();
		const first = new AbortController();
		const second = new AbortController();
		const results = [
			shared.run('a', operation.start, first.signal, 'aborted'),
			shared.run('a', operation.start, second.signal, 'aborted')
		];
		first.abort();
		second.abort();
		expect(await Promise.all(results)).toEqual(['aborted', 'aborted']);
		expect(operation.signals[0]?.aborted).toBe(true);
		expect(shared.size).toBe(0);
		void shared.run('a', operation.start, new AbortController().signal, 'aborted');
		expect(operation.signals).toHaveLength(2);
	});

	it('starts nothing for a caller whose signal has already aborted', async () => {
		const shared = new SharedRequests<string>();
		const operation = deferred();
		const controller = new AbortController();
		controller.abort();
		expect(await shared.run('a', operation.start, controller.signal, 'aborted')).toBe('aborted');
		expect(operation.signals).toHaveLength(0);
	});
});
