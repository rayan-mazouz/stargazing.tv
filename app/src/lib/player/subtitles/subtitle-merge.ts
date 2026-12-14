/**
 * The files of one subtitle language, merged and ordered for picking: files whose cues are
 * exactly the same are one file (the list often holds the same file more than once), and the
 * rest order by how much of the picture they caption, the most present first — a file that
 * captions more of the film is the more complete one to pick.
 * @module
 */

import type { SubtitleCue } from './subtitle-cues.ts';
import type { SubtitleSource } from '#lib/streams/subtitle-sources.ts';

/** One of a language's files, read and parsed. */
export interface ReadSubtitleFile {
	readonly source: SubtitleSource;
	readonly cues: readonly SubtitleCue[];
}

/** What makes two files the same: their cues, exactly. */
function cuesKey(cues: readonly SubtitleCue[]): string {
	return cues
		.map((cue) => `${String(cue.start)}\u0001${String(cue.end)}\u0001${cue.lines.join('\u0001')}`)
		.join('\u0002');
}

/** How much of the picture `cues` caption: the union of their spans, in seconds. */
function presentDuration(cues: readonly SubtitleCue[]): number {
	const ordered = cues
		.map((cue) => ({ start: cue.start, end: Math.max(cue.start, cue.end) }))
		.toSorted((first, second) => first.start - second.start);
	let present = 0;
	let reach = -1;
	for (const span of ordered) {
		if (span.end <= reach) continue;
		present += span.end - Math.max(span.start, reach);
		reach = span.end;
	}
	return present;
}

/**
 * `files` with the same-cues ones merged into their first, ordered by the time they present,
 * most first, and equally present ones keeping the order they were read in.
 */
export function mergeSubtitleFiles(
	files: readonly ReadSubtitleFile[]
): readonly ReadSubtitleFile[] {
	const merged: ReadSubtitleFile[] = [];
	const keys = new Map<string, ReadSubtitleFile>();
	for (const file of files) {
		const key = cuesKey(file.cues);
		if (keys.has(key)) continue;
		keys.set(key, file);
		merged.push(file);
	}
	return merged.toSorted(
		(first, second) => presentDuration(second.cues) - presentDuration(first.cues)
	);
}
