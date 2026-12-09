/**
 * Subtitle cues, as both parsers produce them: when each shows and its lines of plain text. Markup
 * (WebVTT and SRT tags, ASS overrides such as `{\an8}`) is removed and entities decoded, so the
 * overlay renders text only, never HTML, in a style that is entirely ours.
 * @module
 */

/** One subtitle: shown from `start` to `end` (seconds of the video), as lines of plain text. */
export interface SubtitleCue {
	readonly start: number;
	readonly end: number;
	readonly lines: readonly string[];
}

/** The entities subtitle files use, and what they stand for. */
const ENTITIES: Readonly<Record<string, string>> = {
	'&amp;': '&',
	'&lt;': '<',
	'&gt;': '>',
	'&quot;': '"',
	'&apos;': "'",
	'&#39;': "'",
	'&nbsp;': '\u00a0',
	'&lrm;': '\u200e',
	'&rlm;': '\u200f'
};

/** A timestamp: `[hours:]minutes:seconds` with `.` or `,` before 1 to 3 digits of milliseconds. */
const TIMESTAMP_PATTERN = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/;

/** A timing line: two timestamps around `-->`, maybe followed by WebVTT cue settings. */
const TIMING_PATTERN = /^\s*(\S+)\s+-->\s+(\S+)(?:\s.*)?$/;

/** The seconds a timestamp stands for, or `undefined` when it isn't one. */
export function parseTimestamp(text: string): number | undefined {
	const match = TIMESTAMP_PATTERN.exec(text);
	if (match === null) return undefined;
	const [, hours = '0', minutes = '0', wholeSeconds = '0', fraction = '0'] = match;
	if (Number(minutes) > 59 || Number(wholeSeconds) > 59) return undefined;
	const milliseconds = Number(fraction.padEnd(3, '0'));
	return Number(hours) * 3600 + Number(minutes) * 60 + Number(wholeSeconds) + milliseconds / 1000;
}

/** The start and end of a timing line, or `undefined` when the line isn't one. */
export function parseTiming(line: string): { start: number; end: number } | undefined {
	const match = TIMING_PATTERN.exec(line);
	if (match === null) return undefined;
	const start = parseTimestamp(match[1] ?? '');
	const end = parseTimestamp(match[2] ?? '');
	if (start === undefined || end === undefined) return undefined;
	return { start, end };
}

/** A cue's text lines as plain text: tags and overrides removed, entities decoded, blank lines dropped. */
export function plainLines(lines: readonly string[]): readonly string[] {
	return lines
		.map((line) =>
			line
				.replace(/<[^>]*>/g, '')
				.replace(/\{\\[^}]*\}/g, '')
				.replace(
					/&(?:amp|lt|gt|quot|apos|#39|nbsp|lrm|rlm);/g,
					(entity) => ENTITIES[entity] ?? entity
				)
				.trim()
		)
		.filter((line) => line !== '');
}

/** The cue of `timing` and `lines`, or `undefined` when it shows nothing or for no time. */
export function cueOf(
	timing: { start: number; end: number },
	lines: readonly string[]
): SubtitleCue | undefined {
	const text = plainLines(lines);
	if (text.length === 0 || timing.end <= timing.start) return undefined;
	return { start: timing.start, end: timing.end, lines: text };
}

/** Splits a file's text into blocks of non-blank lines. */
export function blocksOf(text: string): readonly (readonly string[])[] {
	const blocks: string[][] = [];
	let current: string[] = [];
	for (const line of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
		if (line.trim() !== '') {
			current.push(line);
		} else if (current.length > 0) {
			blocks.push(current);
			current = [];
		}
	}
	if (current.length > 0) blocks.push(current);
	return blocks;
}
