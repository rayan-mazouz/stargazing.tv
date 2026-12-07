/**
 * Decides when a device drops frames persistently (AGENTS.md, Visual effects). The frame watch
 * measures windows of time while something animates, each as its length and the time spent in
 * long frames; a window is janky when long frames fill a large share of it, and the device is
 * too slow for full effects when most recent windows are janky. One slow moment (a page loading,
 * a garbage collection) never decides alone.
 * @module
 */

/**
 * A frame longer than this is a visibly dropped one: under 20 frames a second, where motion
 * stutters on any screen.
 */
export const LONG_FRAME_MS = 50;

/** How long the watch measures after an animation starts, as one window. */
export const WATCH_WINDOW_MS = 1000;

/** A window shorter than this (the page was hidden, the watch stopped) is too short to judge. */
export const MINIMUM_WINDOW_MS = 500;

/** A window is janky when long frames take at least this share of it. */
export const JANKY_SHARE = 0.25;

/** How many recent windows the detector remembers. */
export const WINDOWS_CONSIDERED = 5;

/** How many of the recent windows must be janky to reduce the effects. */
export const JANKY_WINDOWS_TO_REDUCE = 3;

/** One measured window. */
export interface FrameWindow {
	/** How long the window lasted. */
	readonly durationMs: number;
	/** The time spent in frames longer than {@link LONG_FRAME_MS} during the window. */
	readonly longFramesMs: number;
}

/** Whether `window` is janky: long frames take at least {@link JANKY_SHARE} of it. */
export function isJanky(window: FrameWindow): boolean {
	return window.longFramesMs >= window.durationMs * JANKY_SHARE;
}

/** Remembers the recent windows, and says when frames drop persistently. */
export class FrameDropDetector {
	readonly #recent: boolean[] = [];

	/**
	 * Records `window`, and returns whether frames now drop persistently: at least
	 * {@link JANKY_WINDOWS_TO_REDUCE} of the last {@link WINDOWS_CONSIDERED} windows are janky.
	 * A window shorter than {@link MINIMUM_WINDOW_MS} is ignored.
	 */
	record(window: FrameWindow): boolean {
		if (window.durationMs < MINIMUM_WINDOW_MS) return false;
		this.#recent.push(isJanky(window));
		if (this.#recent.length > WINDOWS_CONSIDERED) this.#recent.shift();
		return this.#recent.filter(Boolean).length >= JANKY_WINDOWS_TO_REDUCE;
	}
}
