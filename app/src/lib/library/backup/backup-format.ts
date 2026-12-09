/**
 * The backup format (AGENTS.md, Backups and Formats): one JSON file holding the whole library (the
 * watch progress, the watchlist and the settings, never the device settings), with the format's
 * name, its version, when the backup was made and the device that made it. Reading a backup
 * validates every field and every id before anything uses it; a backup of another version is
 * refused, naming both versions.
 * @module
 */

import * as v from 'valibot';
import { failure, success, type Result } from '#lib/result.ts';
import type { LibraryContents } from '../library-contents.ts';
import { settingsSchema } from '../settings.ts';
import { timestampSchema, type Timestamp } from '../timestamp.ts';
import {
	MAXIMUM_PROGRESS_ENTRIES,
	progressEntrySchema,
	progressKey,
	titleKey
} from '../watch-progress.ts';
import { MAXIMUM_WATCHLIST_ENTRIES, watchlistEntrySchema } from '../watchlist.ts';
import { deviceIdSchema, type DeviceId } from './device-id.ts';

/** The backup format's name. */
export const BACKUP_FORMAT_NAME = 'stargazing.backup';

/** The backup format's version: the only one this app writes and reads. */
export const BACKUP_FORMAT_VERSION = 0;

/** A backup. */
export interface Backup {
	readonly format: typeof BACKUP_FORMAT_NAME;
	readonly version: typeof BACKUP_FORMAT_VERSION;
	readonly madeAt: Timestamp;
	readonly deviceId: DeviceId;
	readonly library: LibraryContents;
}

/** Why a backup couldn't be read. */
export type BackupReadError =
	/** The file is larger than a backup can be. */
	| { readonly kind: 'tooLarge' }
	/** The file isn't a backup: not JSON, or another format. */
	| { readonly kind: 'notBackup' }
	/** A backup of another version than this app's. */
	| { readonly kind: 'otherVersion'; readonly found: number; readonly expected: number }
	/** A backup of this version, with a field that fails its schema. */
	| { readonly kind: 'invalid' };

/** The format's name and version, read before the rest, to tell another version apart. */
const headerSchema = v.object({
	format: v.literal(BACKUP_FORMAT_NAME),
	version: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
});

/** Whether no two of `keys` are the same: one entry per movie, episode or title. */
function allDifferent(keys: readonly string[]): boolean {
	return new Set(keys).size === keys.length;
}

const backupSchema = v.strictObject({
	format: v.literal(BACKUP_FORMAT_NAME),
	version: v.literal(BACKUP_FORMAT_VERSION),
	madeAt: timestampSchema,
	deviceId: deviceIdSchema,
	library: v.strictObject({
		settings: v.strictObject(settingsSchema.entries),
		progress: v.pipe(
			v.array(v.strictObject(progressEntrySchema.entries)),
			v.maxLength(MAXIMUM_PROGRESS_ENTRIES),
			v.check((entries) => allDifferent(entries.map((entry) => progressKey(entry.media))))
		),
		watchlist: v.pipe(
			v.array(v.strictObject(watchlistEntrySchema.entries)),
			v.maxLength(MAXIMUM_WATCHLIST_ENTRIES),
			v.check((entries) => allDifferent(entries.map((entry) => titleKey(entry.title))))
		)
	})
});

/** The backup `value` (parsed JSON) holds, or why it isn't a backup this app reads. */
export function readBackup(value: unknown): Result<Backup, BackupReadError> {
	const header = v.safeParse(headerSchema, value);
	if (!header.success) return failure({ kind: 'notBackup' });
	if (header.output.version !== BACKUP_FORMAT_VERSION) {
		return failure({
			kind: 'otherVersion',
			found: header.output.version,
			expected: BACKUP_FORMAT_VERSION
		});
	}
	const backup = v.safeParse(backupSchema, value);
	return backup.success ? success(backup.output) : failure({ kind: 'invalid' });
}

/** The backup the text of a file holds, or why it isn't one this app reads. */
export function parseBackup(text: string): Result<Backup, BackupReadError> {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return failure({ kind: 'notBackup' });
	}
	return readBackup(value);
}

/** A backup of `library`, made by `deviceId` at `madeAt`. */
export function backupOf(library: LibraryContents, deviceId: DeviceId, madeAt: Timestamp): Backup {
	return {
		format: BACKUP_FORMAT_NAME,
		version: BACKUP_FORMAT_VERSION,
		madeAt,
		deviceId,
		library
	};
}
