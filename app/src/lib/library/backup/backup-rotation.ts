/**
 * Rotation (AGENTS.md, Backups): after each successful backup, this device's oldest backups beyond
 * the number to keep are deleted, with this device's leftover partial files. Only names that are
 * wholly a backup's name with this device's id, or that followed by `.partial`, are ever deleted:
 * never another device's backup, another file or a subfolder, and never the backup just written.
 * Rotation is best-effort: each deletion that fails is reported and left for the next time, and
 * nothing in it can undo the backup.
 * @module
 */

import { failure, success, type Result } from '#lib/result.ts';
import { isBackupOf, isPartialOf } from './backup-name.ts';
import type { BackupFolder, BackupFolderError } from './backup-folder.ts';
import type { DeviceId } from './device-id.ts';

/** The fewest backups a device keeps. */
export const MINIMUM_KEPT_BACKUPS = 1;

/** The most backups a device keeps. */
export const MAXIMUM_KEPT_BACKUPS = 100;

/** How many backups a device keeps unless the user chooses otherwise. */
export const DEFAULT_KEPT_BACKUPS = 10;

/**
 * The names in `names` that rotation deletes: `deviceId`'s partial files, and its backups but the
 * `keep` newest, `justWritten` always among those kept.
 */
export function rotationDeletions(
	names: readonly string[],
	deviceId: DeviceId,
	keep: number,
	justWritten: string
): readonly string[] {
	const unique = [...new Set(names)];
	const partials = unique.filter((name) => isPartialOf(name, deviceId));
	// Names sort by time: the newest last.
	const others = unique
		.filter((name) => name !== justWritten && isBackupOf(name, deviceId))
		.toSorted()
		.toReversed();
	const keptOthers = Math.max(0, Math.max(MINIMUM_KEPT_BACKUPS, keep) - 1);
	return [...partials, ...others.slice(keptOthers)];
}

/** How rotation went. */
export interface RotationOutcome {
	/** The names deleted. */
	readonly deleted: readonly string[];
	/** The names rotation should have deleted but couldn't, left for next time. */
	readonly failed: readonly string[];
}

/**
 * Rotates `folder` after the backup `justWritten`: lists it and deletes what
 * {@link rotationDeletions} says. A failed listing is the only error; a failed deletion is in the
 * outcome, and the others still go.
 */
export async function rotate(
	folder: BackupFolder,
	deviceId: DeviceId,
	keep: number,
	justWritten: string
): Promise<Result<RotationOutcome, BackupFolderError>> {
	const listed = await folder.list();
	if (!listed.ok) return failure(listed.error);
	const deleted: string[] = [];
	const failed: string[] = [];
	for (const name of rotationDeletions(listed.value, deviceId, keep, justWritten)) {
		const result = await folder.delete(name);
		// A file already gone is as good as deleted.
		if (result.ok || result.error.kind === 'notFound') deleted.push(name);
		else failed.push(name);
	}
	return success({ deleted, failed });
}
