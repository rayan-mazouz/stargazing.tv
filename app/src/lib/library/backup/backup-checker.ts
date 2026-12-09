/**
 * Summarizes backup files (`backup-summary.ts`) in the backup worker, off the main thread. Each
 * answer is validated where it arrives. Should the worker fail to start or answer something
 * invalid, the file is summarized on the main thread instead: a slower frame is better than a
 * backup that can never be checked.
 * @module
 */

import type { Result } from '#lib/result.ts';
import type { BackupReadError } from './backup-format.ts';
import { readSummaryResult, summarizeBackup, type BackupSummary } from './backup-summary.ts';

/** Summarizes backup files. Close it once done with it. */
export interface BackupChecker {
	readonly summarize: (text: string) => Promise<Result<BackupSummary, BackupReadError>>;
	readonly close: () => void;
}

/** A checker that summarizes on the calling thread: for tests, and as the worker's fallback. */
export const directChecker: BackupChecker = {
	summarize: (text) => Promise.resolve(summarizeBackup(text)),
	close: () => undefined
};

/** A checker running in the backup worker, started on first use and stopped by `close`. */
export function workerChecker(): BackupChecker {
	let worker: Worker | undefined;
	let broken = false;
	let nextId = 0;
	const pending = new Map<number, (result: unknown) => void>();

	function failAll(): void {
		broken = true;
		worker?.terminate();
		worker = undefined;
		for (const answer of pending.values()) answer(undefined);
		pending.clear();
	}

	function start(): Worker {
		const started = new Worker(new URL('./backup-worker.ts', import.meta.url), {
			type: 'module'
		});
		started.addEventListener('message', (event: MessageEvent<unknown>) => {
			const data: unknown = event.data;
			if (typeof data !== 'object' || data === null) return;
			const id: unknown = Reflect.get(data, 'id');
			if (typeof id !== 'number') return;
			const answer = pending.get(id);
			pending.delete(id);
			answer?.(Reflect.get(data, 'result'));
		});
		started.addEventListener('error', failAll);
		started.addEventListener('messageerror', failAll);
		return started;
	}

	return {
		async summarize(text) {
			if (broken) return summarizeBackup(text);
			worker ??= start();
			const id = nextId++;
			const answered = new Promise<unknown>((resolve) => {
				pending.set(id, resolve);
			});
			worker.postMessage({ id, text });
			return readSummaryResult(await answered) ?? summarizeBackup(text);
		},
		close() {
			worker?.terminate();
			worker = undefined;
			for (const answer of pending.values()) answer(undefined);
			pending.clear();
		}
	};
}
