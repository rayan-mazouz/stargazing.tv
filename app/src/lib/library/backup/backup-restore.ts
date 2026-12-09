/**
 * Restore (AGENTS.md, Backups): the backups found in the folder (every device's, newest first),
 * reading the one chosen or a file the user picked (with a size cap, before parsing), validating
 * it in full before anything changes, and applying it with "merge" (the merge rule) or "replace"
 * (the library becomes the backup's). Settings come from the backup either way; the device
 * settings, the backup settings among them, are never touched. Before a replace, a backup of the
 * current library is written first when a folder is set up. Loaded on demand, with the backup
 * settings.
 * @module
 */

import { MAXIMUM_BACKUP_BYTES } from '@stargazing/bridge/backup-names';
import { failure, success, type Result } from '#lib/result.ts';
import { mergeLibraries } from '../library-contents.ts';
import type { LibraryState } from '../library-state.svelte.ts';
import type { SettingsState } from '../settings-state.svelte.ts';
import { mayWrite } from '../storage-status.ts';
import type { Timestamp } from '../timestamp.ts';
import type { BackupFolder, BackupFolderError } from './backup-folder.ts';
import { parseBackup, type Backup, type BackupReadError } from './backup-format.ts';
import { parseBackupName } from './backup-name.ts';
import type { BackupProblem } from './backup-settings.ts';
import type { BackupOutcome } from './backups.svelte.ts';
import type { DeviceId } from './device-id.ts';

/** A backup found in the folder, as its name tells it. */
export interface ListedBackup {
	readonly name: string;
	readonly madeAt: Timestamp;
	readonly deviceId: DeviceId;
}

/** The backups among `names` (partial files and other names left out), newest first. */
export function listedBackups(names: readonly string[]): readonly ListedBackup[] {
	const listed = [...new Set(names)].flatMap((name): ListedBackup[] => {
		const parts = parseBackupName(name);
		return parts === undefined ? [] : [{ name, ...parts }];
	});
	return listed.toSorted((first, second) =>
		first.madeAt === second.madeAt
			? second.name.localeCompare(first.name)
			: second.madeAt.localeCompare(first.madeAt)
	);
}

/** Why a backup couldn't be read for a restore. */
export type RestoreReadError = BackupReadError | BackupFolderError;

/** The backup `name` of `folder`, validated in full. */
export async function readFolderBackup(
	folder: BackupFolder,
	name: string
): Promise<Result<Backup, RestoreReadError>> {
	const read = await folder.read(name);
	return read.ok ? parseBackup(read.value) : read;
}

/** The backup in a file the user picked, validated in full; refused unread past the size cap. */
export async function readPickedBackup(file: Blob): Promise<Result<Backup, RestoreReadError>> {
	if (file.size > MAXIMUM_BACKUP_BYTES) return failure({ kind: 'tooLarge' });
	let text: string;
	try {
		text = await file.text();
	} catch {
		return failure({ kind: 'failed' });
	}
	return parseBackup(text);
}

/** How a restore applies a backup. */
export type RestoreMode = 'merge' | 'replace';

/** Why a restore didn't happen. */
export type RestoreError =
	/** The library on the device couldn't be read: merging into what is in memory would lose it. */
	| { readonly kind: 'libraryUnread' }
	/** The settings on the device couldn't be read: reset them first. */
	| { readonly kind: 'settingsUnread' }
	/** The backup of the current library a replace writes first failed. */
	| { readonly kind: 'safetyBackupFailed'; readonly problem: BackupProblem };

/** What a restore changes, and how it backs up first. */
export interface RestoreContext {
	readonly library: LibraryState;
	readonly settings: SettingsState;
	/** Writes a backup of the current library (`Backups.backUpNow`). */
	readonly backUpNow: () => Promise<BackupOutcome>;
}

/** What a restore is asked to do. */
export interface RestoreRequest {
	readonly backup: Backup;
	readonly mode: RestoreMode;
	/**
	 * Whether a backup of the current library is written before a replace: when a folder is set
	 * up, unless the user chose to replace anyway after that backup failed.
	 */
	readonly backUpFirst: boolean;
}

/** Restores `request.backup` into the library. */
export async function restoreBackup(
	request: RestoreRequest,
	context: RestoreContext
): Promise<Result<undefined, RestoreError>> {
	const { library, settings } = context;
	if (!mayWrite(settings.storage)) return failure({ kind: 'settingsUnread' });
	if (request.mode === 'merge' && !mayWrite(library.storage)) {
		return failure({ kind: 'libraryUnread' });
	}
	if (request.mode === 'replace' && request.backUpFirst) {
		const made = await context.backUpNow();
		if (!made.ok) return failure({ kind: 'safetyBackupFailed', problem: made.error });
	}
	const restored =
		request.mode === 'merge'
			? mergeLibraries(
					{ ...library.entries(), settings: settings.librarySettings() },
					request.backup.library
				)
			: request.backup.library;
	library.replace(restored);
	settings.update(restored.settings);
	return success(undefined);
}
