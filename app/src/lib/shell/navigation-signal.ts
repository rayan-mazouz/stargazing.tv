/**
 * An `AbortSignal` per navigation. SvelteKit gives `load` functions none, so the root layout
 * starts a new one before each navigation, aborting the previous one: the requests of a page the
 * user has already left (or of a search they typed on from) stop at once.
 * @module
 */

/** The signal of the current navigation. */
export class NavigationSignal {
	#controller = new AbortController();

	/** The current navigation's signal: what a `load` function passes to the catalog. */
	get signal(): AbortSignal {
		return this.#controller.signal;
	}

	/** Starts a new navigation, aborting the previous one's requests. */
	begin(): void {
		this.#controller.abort();
		this.#controller = new AbortController();
	}
}
