/**
 * Deduplication of identical requests in flight: while a request runs, a second caller asking
 * for the same key joins it instead of starting another. Each caller keeps its own `AbortSignal`:
 * a caller that aborts stops waiting at once, and the shared request is aborted only once every
 * caller has left.
 * @module
 */

/**
 * The error a caller whose `signal` aborted is rejected with: the signal's reason, a
 * `DOMException` named `AbortError` unless the code that aborted gave another `Error`.
 */
function abortError(signal: AbortSignal): Error {
	const reason: unknown = signal.reason;
	return reason instanceof Error
		? reason
		: new DOMException('The operation was aborted.', 'AbortError');
}

interface Running<Value> {
	readonly promise: Promise<Value>;
	readonly controller: AbortController;
	callers: number;
}

/** Runs one shared operation per key at a time. */
export class SharedRequests<Value> {
	readonly #running = new Map<string, Running<Value>>();

	/**
	 * Runs `start` for `key`, or joins the run already in flight for it.
	 *
	 * @param start Starts the operation; its signal aborts once every caller has left. It should
	 * settle soon after, and never reject except on a bug.
	 * @param signal The caller's signal.
	 * @returns The operation's value.
	 * @throws The reason of `signal`, when it is aborted before the value arrives.
	 */
	run(
		key: string,
		start: (signal: AbortSignal) => Promise<Value>,
		signal: AbortSignal
	): Promise<Value> {
		signal.throwIfAborted();
		const running = this.#running.get(key) ?? this.#start(key, start);
		running.callers += 1;
		return new Promise<Value>((resolve, reject) => {
			const leave = (): void => {
				running.callers -= 1;
				if (running.callers === 0) {
					running.controller.abort();
					if (this.#running.get(key) === running) this.#running.delete(key);
				}
				reject(abortError(signal));
			};
			signal.addEventListener('abort', leave, { once: true });
			running.promise.then(
				(value) => {
					signal.removeEventListener('abort', leave);
					resolve(value);
				},
				(error: unknown) => {
					signal.removeEventListener('abort', leave);
					reject(
						error instanceof Error
							? error
							: new Error('The shared operation failed.', { cause: error })
					);
				}
			);
		});
	}

	/** How many operations are in flight. */
	get size(): number {
		return this.#running.size;
	}

	#start(key: string, start: (signal: AbortSignal) => Promise<Value>): Running<Value> {
		const controller = new AbortController();
		const running: Running<Value> = {
			promise: start(controller.signal).finally(() => {
				if (this.#running.get(key) === running) this.#running.delete(key);
			}),
			controller,
			callers: 0
		};
		this.#running.set(key, running);
		return running;
	}
}
