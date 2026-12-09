/**
 * When the app checks for updates: once at start, then every 6 hours while it is open
 * (`AGENTS.md`, Distribution and updates), each interval counted from the end of the previous
 * check, so slow checks never pile up.
 * @module
 */

/** The time between two checks. */
export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Runs `check` now and every {@link UPDATE_CHECK_INTERVAL_MS} after each one ends, until the
 * returned function is called. `check` never rejects.
 */
export function scheduleUpdateChecks(check: () => Promise<void>): () => void {
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const run = async (): Promise<void> => {
		await check();
		if (!stopped) timer = setTimeout(() => void run(), UPDATE_CHECK_INTERVAL_MS);
	};
	void run();
	return () => {
		stopped = true;
		clearTimeout(timer);
	};
}
