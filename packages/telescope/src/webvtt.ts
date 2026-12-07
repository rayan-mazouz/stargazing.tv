/**
 * Reading the cues of a WebVTT file: their times and text. Shared by the
 * thumbnail indexes and the chapter lists providers serve. Caption files
 * aren't parsed here: the library only lists them (see `Caption`).
 *
 * @module
 */
import { failure, success, type Result } from './result.ts';

/** One cue of a WebVTT file. */
export interface Cue {
	/** Start, in seconds. */
	readonly start: number;
	/** End, in seconds; never before `start`. */
	readonly end: number;
	/** The cue's payload, its lines joined by `\n`, as written (not unescaped). */
	readonly text: string;
}

/** `[hh:]mm:ss.ttt`, where hours may have more than two digits. */
const TIMESTAMP_PATTERN = /^(?:(\d+):)?([0-5]\d):([0-5]\d)\.(\d{3})$/;

/**
 * Reads every cue of a WebVTT file, in the file's order. Comment, style and
 * region blocks, cue identifiers and cue settings are skipped.
 *
 * Fails with `invalidResponse` when the file doesn't start with `WEBVTT`, or
 * when a cue's timing can't be read or ends before it starts: a file this
 * library can't read whole is reported, never half-read.
 */
export function parseWebVttCues(text: string): Result<readonly Cue[]> {
	const content = text.replace(/^\uFEFF/, '');
	if (!/^WEBVTT(?:[ \t]|\r?\n|$)/.test(content))
		return failure('invalidResponse', 'not a WebVTT file');

	const cues: Cue[] = [];
	// Blocks are separated by blank lines; the first one is the header.
	for (const block of content.split(/\r?\n[ \t]*\r?\n/).slice(1)) {
		const lines = block.split(/\r?\n/).filter((line) => line.trim() !== '');
		// A cue's timing is its first line, or its second after an identifier.
		// NOTE, STYLE and REGION blocks can't contain "-->", so they are skipped here.
		const timingIndex = lines.slice(0, 2).findIndex((line) => line.includes('-->'));
		const timing = lines[timingIndex];
		if (timing === undefined) continue;

		const [, startText = '', endText = ''] = /^\s*(\S+)\s+-->\s+(\S+)/.exec(timing) ?? [];
		const start = parseTimestamp(startText);
		const end = parseTimestamp(endText);
		if (start === undefined || end === undefined || end < start) {
			return failure(
				'invalidResponse',
				`WebVTT cue has an unreadable timing: ${timing.slice(0, 100)}`
			);
		}
		cues.push({ start, end, text: lines.slice(timingIndex + 1).join('\n') });
	}
	return success(cues);
}

/** Seconds from a WebVTT timestamp, or `undefined` when it isn't one. */
function parseTimestamp(timestamp: string): number | undefined {
	const match = TIMESTAMP_PATTERN.exec(timestamp);
	if (match === null) return undefined;
	const [, hours = '0', minutes = '0', seconds = '0', milliseconds = '0'] = match;
	// Summed in whole milliseconds, so "00:11:41.743" gives exactly 701.743.
	return (
		(Number(hours) * 3_600_000 +
			Number(minutes) * 60_000 +
			Number(seconds) * 1000 +
			Number(milliseconds)) /
		1000
	);
}
