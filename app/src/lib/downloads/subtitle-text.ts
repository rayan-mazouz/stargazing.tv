/**
 * The subtitles saved next to a download, as an SRT file: every media player reads it. Cues come
 * from the same parsers as the player's (WebVTT or SRT, markup removed), so the file holds plain
 * text only.
 * @module
 */

import type { SubtitleCue } from '#lib/player/subtitles/subtitle-cues.ts';

/** `seconds` as an SRT timestamp, `HH:MM:SS,mmm`. */
function srtTimestamp(seconds: number): string {
	const milliseconds = Math.max(0, Math.round(seconds * 1000));
	const hours = Math.floor(milliseconds / 3_600_000);
	const minutes = Math.floor(milliseconds / 60_000) % 60;
	const wholeSeconds = Math.floor(milliseconds / 1000) % 60;
	const pad = (value: number, length = 2): string => String(value).padStart(length, '0');
	return `${pad(hours)}:${pad(minutes)}:${pad(wholeSeconds)},${pad(milliseconds % 1000, 3)}`;
}

/** The text of an SRT file of `cues`, numbered from 1, with Windows line ends as SRT expects. */
export function srtText(cues: readonly SubtitleCue[]): string {
	return cues
		.map(
			(cue, index) =>
				`${String(index + 1)}\r\n${srtTimestamp(cue.start)} --> ${srtTimestamp(cue.end)}\r\n${cue.lines.join('\r\n')}\r\n`
		)
		.join('\r\n');
}
