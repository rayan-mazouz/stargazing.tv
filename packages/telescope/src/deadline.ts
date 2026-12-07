/**
 * Combines a caller's `AbortSignal` with a timeout. Written by hand because
 * `AbortSignal.any` needs Chromium 116 and the library supports Chromium 111.
 *
 * @module
 */

/** A signal that fires when the caller aborts or the time runs out. */
export interface Deadline {
	readonly signal: AbortSignal;
	/** True once the timeout, rather than the caller, aborted the signal. */
	timedOut(): boolean;
	/** Clears the timer and the listener on the caller's signal. Always call it. */
	dispose(): void;
}

/** Starts a deadline of `timeoutMs` that also follows `parent`, when given. */
export function startDeadline(parent: AbortSignal | undefined, timeoutMs: number): Deadline {
	const controller = new AbortController();
	let timedOut = false;
	const abortFromParent = (): void => {
		controller.abort(parent?.reason);
	};
	const timer = setTimeout(() => {
		timedOut = true;
		controller.abort(
			new DOMException(`no answer within ${String(timeoutMs / 1000)} s`, 'TimeoutError')
		);
	}, timeoutMs);

	if (parent?.aborted) abortFromParent();
	else parent?.addEventListener('abort', abortFromParent, { once: true });

	return {
		signal: controller.signal,
		timedOut: () => timedOut,
		dispose: () => {
			clearTimeout(timer);
			parent?.removeEventListener('abort', abortFromParent);
		}
	};
}
