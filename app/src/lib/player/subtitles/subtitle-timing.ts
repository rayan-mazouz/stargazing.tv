/**
 * Which cues show at a moment of the video, with the timing offset the user set for a file out of
 * sync (in steps of 0.1 s, for the current video only).
 * @module
 */

import { seconds, type Seconds } from '#lib/seconds.ts';
import type { SubtitleCue } from './subtitle-cues.ts';

/** One step of the timing offset. */
export const SUBTITLE_OFFSET_STEP = 0.1;

/** The largest offset either way: ten minutes covers any two cuts of one release. */
export const MAX_SUBTITLE_OFFSET = 600;

/**
 * `offset` moved by `steps` steps (negative: earlier), rounded to the step so repeated presses
 * never drift, and kept within {@link MAX_SUBTITLE_OFFSET}. A positive offset shows cues later.
 */
export function shiftSubtitleOffset(offset: Seconds, steps: number): Seconds {
	const shifted = Math.round((offset + steps * SUBTITLE_OFFSET_STEP) * 10) / 10;
	return seconds(Math.min(MAX_SUBTITLE_OFFSET, Math.max(-MAX_SUBTITLE_OFFSET, shifted)));
}

/** A file's cues, indexed to find those showing at any moment fast. */
export class SubtitleTimeline {
	readonly #cues: readonly SubtitleCue[];
	/** The longest cue, which bounds how far back a cue still showing can start. */
	readonly #longest: number;

	/** `cues` must be in start order, as the parsers return them. */
	constructor(cues: readonly SubtitleCue[]) {
		this.#cues = cues;
		this.#longest = cues.reduce((longest, cue) => Math.max(longest, cue.end - cue.start), 0);
	}

	/** The cues showing at `position` of the video, shifted by `offset`, in start order. */
	cuesAt(position: Seconds, offset: Seconds): readonly SubtitleCue[] {
		const time = position - offset;
		// The first cue starting after `time`, by binary search.
		let low = 0;
		let high = this.#cues.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if ((this.#cues[middle]?.start ?? Infinity) <= time) low = middle + 1;
			else high = middle;
		}
		const showing: SubtitleCue[] = [];
		for (let index = low - 1; index >= 0; index--) {
			const cue = this.#cues[index];
			if (cue === undefined || cue.start < time - this.#longest) break;
			if (time < cue.end) showing.push(cue);
		}
		return showing.reverse();
	}
}
