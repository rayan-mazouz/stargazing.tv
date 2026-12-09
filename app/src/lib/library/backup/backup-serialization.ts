/**
 * Writes a backup as JSON text without blocking the interface (AGENTS.md, Performance): a full
 * library is a few thousand entries, too many to stringify in one frame on a slow TV, so the
 * entries are written a chunk at a time, giving the main thread back between chunks. The text is
 * exactly what `JSON.stringify(backup, null, 2)` writes: indented, so a user can read it.
 * @module
 */

import type { Backup } from './backup-format.ts';

/** How many entries are written between two yields: well within a frame at 4× CPU slowdown. */
export const ENTRIES_PER_CHUNK = 200;

/** Gives the main thread back until it has had a chance to draw and handle input. */
export type YieldToMain = () => Promise<void>;

/** Yields through a macrotask, so rendering and input run between chunks. */
export const yieldToMain: YieldToMain = () =>
	new Promise((resolve) => {
		setTimeout(resolve, 0);
	});

/** `value` as indented JSON, each line after the first indented by `depth` levels more. */
function indented(value: unknown, depth: number): string {
	// JSON never holds a raw line break inside a string, so every line break is between lines.
	return JSON.stringify(value, null, 2).replaceAll('\n', `\n${'  '.repeat(depth)}`);
}

/** The JSON array of `entries`, at `depth`, written a chunk at a time. */
async function arrayText(
	entries: readonly unknown[],
	depth: number,
	yieldNow: YieldToMain
): Promise<string> {
	if (entries.length === 0) return '[]';
	const inner = '  '.repeat(depth + 1);
	const parts: string[] = [];
	for (let start = 0; start < entries.length; start += ENTRIES_PER_CHUNK) {
		if (start > 0) await yieldNow();
		for (const entry of entries.slice(start, start + ENTRIES_PER_CHUNK)) {
			parts.push(`${inner}${indented(entry, depth + 1)}`);
		}
	}
	return `[\n${parts.join(',\n')}\n${'  '.repeat(depth)}]`;
}

/** The text of `backup`, the same as `JSON.stringify(backup, null, 2)`. */
export async function serializeBackup(
	backup: Backup,
	yieldNow: YieldToMain = yieldToMain
): Promise<string> {
	const { library } = backup;
	const progress = await arrayText(library.progress, 2, yieldNow);
	const watchlist = await arrayText(library.watchlist, 2, yieldNow);
	return [
		'{',
		`  "format": ${JSON.stringify(backup.format)},`,
		`  "version": ${JSON.stringify(backup.version)},`,
		`  "madeAt": ${JSON.stringify(backup.madeAt)},`,
		`  "deviceId": ${JSON.stringify(backup.deviceId)},`,
		'  "library": {',
		`    "settings": ${indented(library.settings, 2)},`,
		`    "progress": ${progress},`,
		`    "watchlist": ${watchlist}`,
		'  }',
		'}'
	].join('\n');
}
