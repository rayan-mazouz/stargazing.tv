/**
 * Writing one backup (AGENTS.md, Backups), fail-fast: the library is serialized without blocking
 * the interface, written atomically as the folder's storage allows, then read back and validated
 * in full. A backup that fails any step after its write is deleted and reported, so it never
 * counts toward rotation; rotation runs only after a backup that checked out, and its own failures
 * are reported apart without failing the backup. Nothing here changes the library.
 * @module
 */

import type { Clock } from '#lib/clock.ts';
import { failure, success, type Result } from '#lib/result.ts';
import type { LibraryContents } from '../library-contents.ts';
import { now, type Timestamp } from '../timestamp.ts';
import type { BackupChecker } from './backup-checker.ts';
import type { BackupFolder, BackupFolderError } from './backup-folder.ts';
import { backupOf } from './backup-format.ts';
import { backupName } from './backup-name.ts';
import { rotate } from './backup-rotation.ts';
import { serializeBackup, type YieldToMain } from './backup-serialization.ts';
import type { BackupSummary } from './backup-summary.ts';
import type { DeviceId } from './device-id.ts';

/** Why a backup wasn't made. */
export type BackupError =
	| Exclude<BackupFolderError, { kind: 'notFound' } | { kind: 'tooLarge' }>
	/** The file read back wasn't the backup written: it was deleted. */
	| { readonly kind: 'verificationFailed' };

/** A backup made. */
export interface BackupMade {
	readonly name: string;
	readonly madeAt: Timestamp;
	readonly summary: BackupSummary;
	/** Whether rotation left something it should have deleted (retried after the next backup). */
	readonly rotationFailed: boolean;
}

/** What writing a backup needs. */
export interface BackupWriteContext {
	readonly folder: BackupFolder;
	readonly checker: BackupChecker;
	readonly clock: Clock;
	readonly yieldNow?: YieldToMain;
}

/** What to back up, and how many backups this device keeps. */
export interface BackupRequest {
	readonly library: LibraryContents;
	readonly deviceId: DeviceId;
	readonly keep: number;
}

/** A folder error as the backup reports it: a file missing or too large on reading back is a failed check. */
function backupError(error: BackupFolderError): BackupError {
	return error.kind === 'notFound' || error.kind === 'tooLarge'
		? { kind: 'verificationFailed' }
		: error;
}

/** Writes a backup of `request.library` into `context.folder`, checks it, then rotates. */
export async function writeBackup(
	request: BackupRequest,
	context: BackupWriteContext
): Promise<Result<BackupMade, BackupError>> {
	const { folder, checker } = context;
	const madeAt = now(context.clock);
	const name = backupName(madeAt, request.deviceId);
	const text = await serializeBackup(
		backupOf(request.library, request.deviceId, madeAt),
		context.yieldNow
	);
	const written = await folder.write(name, text);
	if (!written.ok) return failure(backupError(written.error));
	const checked = await check(folder, checker, name, text);
	if (!checked.ok) {
		// Deleted so it never counts toward rotation. Deleting fails too only when the folder
		// itself fails (gone, or its permission withdrawn), and the backup is reported either way.
		await folder.delete(name);
		return failure(checked.error);
	}
	const rotation = await rotate(folder, request.deviceId, request.keep, name);
	return success({
		name,
		madeAt,
		summary: checked.value,
		rotationFailed: !rotation.ok || rotation.value.failed.length > 0
	});
}

/** The summary of the backup `name` read back, if it is the `text` written and validates in full. */
async function check(
	folder: BackupFolder,
	checker: BackupChecker,
	name: string,
	text: string
): Promise<Result<BackupSummary, BackupError>> {
	const read = await folder.read(name);
	if (!read.ok) return failure(backupError(read.error));
	if (read.value !== text) return failure({ kind: 'verificationFailed' });
	const summary = await checker.summarize(read.value);
	return summary.ok ? summary : failure({ kind: 'verificationFailed' });
}
