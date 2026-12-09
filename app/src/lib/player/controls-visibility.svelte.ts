/**
 * When the player's controls show: after any input, for a few seconds, and all the time while
 * something keeps them (the video paused or loading, a menu open, a seek preview). A tap on a
 * touch screen hides them at once.
 * @module
 */

/** How long the controls stay after the last input while the video plays. */
export const CONTROLS_HIDE_DELAY_MS = 3000;

/** Whether the controls show. */
export class ControlsVisibility {
	readonly #kept: () => boolean;
	#recentInput = $state(true);
	#timer: ReturnType<typeof setTimeout> | undefined;

	/** `kept` tells whether something keeps the controls showing. */
	constructor(kept: () => boolean) {
		this.#kept = kept;
		this.#restartTimer();
	}

	get visible(): boolean {
		return this.#kept() || this.#recentInput;
	}

	/** Some input happened: the controls show, until the delay passes without another. */
	show(): void {
		this.#recentInput = true;
		this.#restartTimer();
	}

	/** Hides the controls now, unless something keeps them. */
	hide(): void {
		clearTimeout(this.#timer);
		this.#recentInput = false;
	}

	/** A tap: hides the controls when they show, shows them otherwise. */
	toggle(): void {
		if (this.visible) this.hide();
		else this.show();
	}

	/** Stops the timer. */
	dispose(): void {
		clearTimeout(this.#timer);
	}

	#restartTimer(): void {
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => {
			this.#recentInput = false;
		}, CONTROLS_HIDE_DELAY_MS);
	}
}
