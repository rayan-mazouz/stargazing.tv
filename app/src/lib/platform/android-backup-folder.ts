/**
 * The backup folder in the Android app (AGENTS.md, Backups): every operation goes to our plugin
 * (`backups/` in the Android project), which keeps the folder (a folder picked through the Storage
 * Access Framework, or `Documents/stargazing.tv/` on devices without a folder picker), touches only
 * backup files inside it, and writes each one atomically itself. Every answer is validated here
 * before the app sees it; a call the plugin rejects (it never should) is a failure like any other.
 * @module
 */

import { backupReplySchema, backupReplyValueSchemas } from '@stargazing/bridge/backups';
import * as v from 'valibot';
import type {
	BackupFolderError,
	FolderDescription,
	ShellBackupFolder
} from '#lib/library/backup/backup-folder.ts';
import { failure, success, type Result } from '#lib/result.ts';
import type { AndroidShellPlugin } from './android-plugin.ts';

/** The longest folder name the plugin may describe, in UTF-16 code units. */
const MAXIMUM_FOLDER_NAME_LENGTH = 1024;

/** The folder as the plugin describes it. */
const descriptionSchema: v.GenericSchema<unknown, FolderDescription> = v.variant('kind', [
	v.strictObject({ kind: v.literal('none') }),
	v.strictObject({
		kind: v.literal('picked'),
		name: v.pipe(v.string(), v.minLength(1), v.maxLength(MAXIMUM_FOLDER_NAME_LENGTH)),
		problem: v.optional(v.picklist(['folderMissing', 'permissionDenied']))
	}),
	v.strictObject({
		kind: v.literal('documents'),
		writeAccess: v.picklist(['granted', 'needsPermission']),
		earlierInstalls: v.picklist(['visible', 'askable', 'hidden'])
	})
]);

/** The backup folder of the Android plugin `plugin`. */
export function androidBackupFolder(plugin: AndroidShellPlugin): ShellBackupFolder {
	async function ask<Value>(
		call: () => Promise<unknown>,
		valueSchema: v.GenericSchema<unknown, Value>
	): Promise<Result<Value, BackupFolderError>> {
		let reply: unknown;
		try {
			reply = await call();
		} catch {
			return failure({ kind: 'failed' });
		}
		const parsed = v.safeParse(backupReplySchema(valueSchema), reply);
		if (!parsed.success) return failure({ kind: 'failed' });
		return parsed.output.ok ? success(parsed.output.value) : failure(parsed.output.error);
	}

	return {
		describe: () => ask(() => plugin.describeBackupFolder(), descriptionSchema),
		pick: () => ask(() => plugin.pickBackupFolder(), v.optional(descriptionSchema)),
		requestAccess: () => ask(() => plugin.requestBackupFolderAccess(), descriptionSchema),
		list: () => ask(() => plugin.listBackups(), backupReplyValueSchemas.list),
		write: (name, text) =>
			ask(() => plugin.writeBackup({ name, text }), backupReplyValueSchemas.writePartial),
		read: (name) => ask(() => plugin.readBackup({ name }), backupReplyValueSchemas.read),
		delete: (name) => ask(() => plugin.deleteBackup({ name }), backupReplyValueSchemas.delete)
	};
}
