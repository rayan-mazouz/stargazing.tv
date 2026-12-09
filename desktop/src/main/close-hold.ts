/**
 * Holds the window open while the page finishes what it does before closing (`AGENTS.md`,
 * Backups: an automatic backup that is due runs when the app closes). The first request to close
 * is held and the page told; the window closes once the page says it is ready, or after
 * {@link CLOSE_WAIT_MS}, whichever comes first, so a page that never answers can't keep the app
 * open. Electron cancels quitting while a window's close is held, so the window's real close
 * quits the app as usual.
 * @module
 */

/** The longest the window waits for the page before closing, in milliseconds. */
export const CLOSE_WAIT_MS = 10_000;

/** What holding the window's close needs from the shell. */
export interface CloseHoldActions {
	/** Tells the page the app is closing. */
	readonly notifyPage: () => void;
	/** Closes the window for good. */
	readonly close: () => void;
}

/** The window's close, held until the page is ready. */
export class CloseHold {
	#state: 'open' | 'waiting' | 'closing' = 'open';
	#timer: ReturnType<typeof setTimeout> | undefined;
	readonly #actions: CloseHoldActions;

	constructor(actions: CloseHoldActions) {
		this.#actions = actions;
	}

	/** The window is asked to close: whether to hold it (the shell then prevents the close). */
	closeRequested(): boolean {
		if (this.#state === 'closing') return false;
		if (this.#state === 'open') {
			this.#state = 'waiting';
			this.#timer = setTimeout(this.pageReady, CLOSE_WAIT_MS);
			this.#actions.notifyPage();
		}
		return true;
	}

	/** The page is ready to close (or stopped answering): the window closes, if it was held. */
	readonly pageReady = (): void => {
		if (this.#state !== 'waiting') return;
		this.#state = 'closing';
		clearTimeout(this.#timer);
		this.#actions.close();
	};
}
