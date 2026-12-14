/**
 * The files of one subtitle language, merged and ordered for picking: files whose cues are
 * exactly the same are one file (the list often holds the same file more than once), and the
 * rest keep their rank: the provider's captions first, then the subtitle service's files.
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

/**
 * `files` with the same-cues ones merged into their first, in the order they were read in.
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
	return merged;
}
