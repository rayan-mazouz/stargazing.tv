/**
 * Writing one backup into the shell's backup folder, loaded on demand the first time a backup
 * runs (`backups.svelte.ts`): the shell's folder, the worker that checks the file read back,
 * and `backup-writer.ts`. Outside the shells there is no folder.
 * @module
 */

import { systemClock } from '#lib/clock.ts';
import { shellBackupFolder } from '#lib/platform/shell-backup-folder.ts';
import { failure } from '#lib/result.ts';
import type { RunBackup } from './backups.svelte.ts';
import { workerChecker } from './backup-checker.ts';
import { writeBackup } from './backup-writer.ts';

/** Writes a backup into the shell's backup folder, and rotates it. */
export const runBackup: RunBackup = async (request) => {
	const folder = await shellBackupFolder();
	if (folder === undefined) return failure({ kind: 'noFolder' });
	const checker = workerChecker();
	try {
		return await writeBackup(request, { folder, checker, clock: systemClock });
	} finally {
		checker.close();
	}
};
