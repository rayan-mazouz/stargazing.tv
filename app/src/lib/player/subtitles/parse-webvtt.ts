/**
 * Reads WebVTT files: the `WEBVTT` header, then cues of an optional identifier, a timing line
 * (`00:01:02.500 --> 00:01:04.000 align:start`) and the text. Comments (`NOTE`), styles and
 * regions are skipped, and so are cue settings: the overlay places every cue itself.
 * @module
 */

import { blocksOf, cueOf, parseTiming, type SubtitleCue } from './subtitle-cues.ts';

/** Whether `text` starts like a WebVTT file. */
export function isWebVtt(text: string): boolean {
	return /^\uFEFF?WEBVTT(?:[ \t]|\r|\n|$)/.test(text);
}

/** Blocks that aren't cues. */
const NON_CUE_BLOCK = /^(?:NOTE|STYLE|REGION)(?:\s|$)/;

/** The cues of a WebVTT file, in time order; empty when it isn't one or holds none. */
export function parseWebVtt(text: string): readonly SubtitleCue[] {
	if (!isWebVtt(text)) return [];
	const cues: SubtitleCue[] = [];
	// The first block is the header.
	for (const block of blocksOf(text).slice(1)) {
		if (NON_CUE_BLOCK.test(block[0] ?? '')) continue;
		const timingIndex = block.findIndex((line) => line.includes('-->'));
		if (timingIndex < 0 || timingIndex > 1) continue;
		const timing = parseTiming(block[timingIndex] ?? '');
		if (timing === undefined) continue;
		const cue = cueOf(timing, block.slice(timingIndex + 1));
		if (cue !== undefined) cues.push(cue);
	}
	return cues.toSorted((first, second) => first.start - second.start);
}
