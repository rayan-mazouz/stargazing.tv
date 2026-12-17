/**
 * One request shared by several providers of a lookup (miaw.tv's: one `/api/watch` reply serves
 * both), made once, on the first provider's call.
 *
 * @module
 */

/**
 * Shares `start`'s request between every caller: the first call starts it, the others wait for
 * the same answer. Each caller stops waiting when its own signal aborts, rejecting with its
 * reason; the request itself is aborted only once every caller waiting for it has.
 */
export function sharedRequest<Value>(
	start: (signal: AbortSignal) => Promise<Value>
): (signal: AbortSignal) => Promise<Value> {
	const controller = new AbortController();
	let request: Promise<Value> | undefined;
	let waiting = 0;
	return (signal) => {
		if (signal.aborted) return Promise.reject(abortReason(signal));
		request ??= start(controller.signal);
		const shared = request;
		waiting++;
		return new Promise<Value>((resolve, reject) => {
			let left = false;
			const leave = (): void => {
				if (left) return;
				left = true;
				waiting--;
				signal.removeEventListener('abort', stop);
			};
			function stop(): void {
				leave();
				if (waiting === 0) controller.abort(signal.reason);
				reject(abortReason(signal));
			}
			signal.addEventListener('abort', stop, { once: true });
			shared.then(
				(value) => {
					leave();
					resolve(value);
				},
				(error: unknown) => {
					leave();
					reject(error instanceof Error ? error : new Error(String(error)));
				}
			);
		});
	};
}

/** The reason a signal aborted, as an `Error`, as `fetch` rejects with it. */
function abortReason(signal: AbortSignal): Error {
	const reason: unknown = signal.reason;
	return reason instanceof Error ? reason : new Error(String(reason));
}
