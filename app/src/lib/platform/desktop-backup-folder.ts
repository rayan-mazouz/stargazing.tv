/**
 * The backup folder in the desktop app (AGENTS.md, Backups): every operation goes to the main
 * process through the bridge (`@stargazing/bridge/backups`), which keeps the folder's path and
 * touches only backup files inside it; every answer is validated here before the app sees it. A
 * backup is written atomically: its partial file first, then renamed; a partial file left by a
 * failure is deleted at once, or by the next rotation.
 * @module
 */

import { backupReplySchema, backupReplyValueSchemas } from '@stargazing/bridge/backups';
import type { BackupOperation } from '@stargazing/bridge/contract';
import { partialNameOf } from '@stargazing/bridge/backup-names';
import * as v from 'valibot';
import type { BackupFolderError, ShellBackupFolder } from '#lib/library/backup/backup-folder.ts';
import { failure, success, type Result } from '#lib/result.ts';
import type { DesktopShell } from './desktop-bridge.ts';

/** The backup folder of the desktop shell `shell`. */
export function desktopBackupFolder(shell: Pick<DesktopShell, 'backups'>): ShellBackupFolder {
	async function ask<Value>(
		operation: BackupOperation,
		valueSchema: v.GenericSchema<unknown, Value>
	): Promise<Result<Value, BackupFolderError>> {
		const parsed = v.safeParse(backupReplySchema(valueSchema), await shell.backups(operation));
		if (!parsed.success) return failure({ kind: 'failed' });
		return parsed.output.ok ? success(parsed.output.value) : failure(parsed.output.error);
	}

	return {
		describe: () => ask({ type: 'describeBackupFolder' }, backupReplyValueSchemas.describe),
		pick: () => ask({ type: 'pickBackupFolder' }, backupReplyValueSchemas.pick),
		// The desktop app writes any folder the user picks: there is no access to ask for.
		requestAccess: () => ask({ type: 'describeBackupFolder' }, backupReplyValueSchemas.describe),
		list: () => ask({ type: 'listBackups' }, backupReplyValueSchemas.list),
		async write(name, text) {
			const written = await ask(
				{ type: 'writeBackupPartial', name, text },
				backupReplyValueSchemas.writePartial
			);
			const committed = written.ok
				? await ask({ type: 'commitBackup', name }, backupReplyValueSchemas.commit)
				: written;
			if (!committed.ok) {
				await ask(
					{ type: 'deleteBackup', name: partialNameOf(name) },
					backupReplyValueSchemas.delete
				);
			}
			return committed;
		},
		read: (name) => ask({ type: 'readBackup', name }, backupReplyValueSchemas.read),
		delete: (name) => ask({ type: 'deleteBackup', name }, backupReplyValueSchemas.delete)
	};
}
