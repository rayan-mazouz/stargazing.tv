/**
 * Keeps the screen on during playback. In the desktop app, through the Screen Wake Lock API (the
 * shell grants its permission); the Android app will keep the window's flag instead, behind the
 * same function. The system releases a wake lock whenever the page is hidden, so it is asked for
 * again each time the page comes back.
 * @module
 */

/** What keeping the screen on needs from the page. */
export interface WakeLockEnvironment {
	/** `navigator.wakeLock`, `undefined` where the API is missing. */
	readonly wakeLock: Pick<WakeLock, 'request'> | undefined;
	/** The page's `document`: its visibility, and the event that tells of its changes. */
	readonly document: {
		readonly visibilityState: DocumentVisibilityState;
		addEventListener(type: 'visibilitychange', listener: () => void): void;
		removeEventListener(type: 'visibilitychange', listener: () => void): void;
	};
}

/** The page's own environment. */
function pageEnvironment(): WakeLockEnvironment {
	return { wakeLock: 'wakeLock' in navigator ? navigator.wakeLock : undefined, document };
}

/**
 * Keeps the screen on until the returned function is called. Best effort: where the API is
 * missing, or the system refuses (a battery saver), the screen may sleep, and nothing else
 * changes.
 */
export function keepScreenAwake(environment: WakeLockEnvironment = pageEnvironment()): () => void {
	const { wakeLock, document } = environment;
	let lock: WakeLockSentinel | undefined;
	let requesting = false;
	let stopped = false;

	const request = (): void => {
		if (wakeLock === undefined || stopped || requesting) return;
		if (document.visibilityState !== 'visible' || (lock !== undefined && !lock.released)) return;
		requesting = true;
		wakeLock.request('screen').then(
			(sentinel) => {
				requesting = false;
				if (stopped) void sentinel.release().catch(() => undefined);
				else lock = sentinel;
			},
			() => {
				// Refused: the screen may sleep, which is all this changes.
				requesting = false;
			}
		);
	};

	document.addEventListener('visibilitychange', request);
	request();
	return () => {
		stopped = true;
		document.removeEventListener('visibilitychange', request);
		void lock?.release().catch(() => undefined);
		lock = undefined;
	};
}
