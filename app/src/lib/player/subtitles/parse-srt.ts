/**
 * Reads SRT files: blocks of an optional number, a timing line (`00:01:02,500 --> 00:01:04,000`),
 * and the text. Lenient, as real files need: a block that isn't a cue is skipped, `.` is accepted
 * for `,`, and a missing number is fine. A file with no cue at all is an error.
 * @module
 */

import { blocksOf, cueOf, parseTiming, type SubtitleCue } from './subtitle-cues.ts';

/** The cues of an SRT file, in time order; empty when it holds none. */
export function parseSrt(text: string): readonly SubtitleCue[] {
	const cues: SubtitleCue[] = [];
	for (const block of blocksOf(text)) {
		const timingIndex = block.findIndex((line) => parseTiming(line) !== undefined);
		// The timing line is the first line, or the second after the cue's number.
		if (timingIndex < 0 || timingIndex > 1) continue;
		const timing = parseTiming(block[timingIndex] ?? '');
		if (timing === undefined) continue;
		const cue = cueOf(timing, block.slice(timingIndex + 1));
		if (cue !== undefined) cues.push(cue);
	}
	return cues.toSorted((first, second) => first.start - second.start);
}
