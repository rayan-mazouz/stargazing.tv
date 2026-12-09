/**
 * The names of backup files (`AGENTS.md`, Backups), as data: `backup-names.json` is the one
 * source. The app builds the names and reads their time and device id; the desktop shell accepts
 * no other name in the backup folder; Android's unit tests hold the Kotlin rules to the same file.
 * A backup is `stargazing-backup-<UTC time, YYYY-MM-DDTHH-mm-ssZ>-<device id>.json`, and the file
 * it is written to first, where the storage allows, the same name followed by `.partial`.
 * @module
 */

import rules from '../backup-names.json' with { type: 'json' };

/** The shape of every backup's name (the time's digits aren't checked to be a real date here). */
const BACKUP_NAME = new RegExp(`^${rules.pattern}$`);

/** The shape of a backup's partial file's name. */
const PARTIAL_NAME = new RegExp(`^${rules.pattern}${escape(rules.partialSuffix)}$`);

function escape(text: string): string {
	return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/** How every backup's name starts. */
export const BACKUP_NAME_PREFIX = rules.prefix;

/** How every backup's name ends. */
export const BACKUP_NAME_EXTENSION = rules.extension;

/** What follows a backup's name in the name of its partial file. */
export const PARTIAL_SUFFIX = rules.partialSuffix;

/** The characters of a device id: lowercase Crockford base32, safe in any file system. */
export const DEVICE_ID_ALPHABET = rules.deviceIdAlphabet;

/** How many characters a device id has. */
export const DEVICE_ID_LENGTH = rules.deviceIdLength;

/**
 * The largest backup file read or written, in bytes: far above a full library (the library's
 * bounds keep a backup around a megabyte), and small enough to read whole.
 */
export const MAXIMUM_BACKUP_BYTES = rules.maximumBytes;

/** Whether `name` has the shape of a backup's name, of any device. */
export function isBackupName(name: string): boolean {
	return BACKUP_NAME.test(name);
}

/** Whether `name` has the shape of a backup's partial file's name, of any device. */
export function isPartialBackupName(name: string): boolean {
	return PARTIAL_NAME.test(name);
}

/** The name of the partial file of the backup `name`. */
export function partialNameOf(name: string): string {
	return `${name}${PARTIAL_SUFFIX}`;
}
