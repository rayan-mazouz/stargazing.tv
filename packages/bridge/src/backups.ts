/**
 * The backup folder's messages (`AGENTS.md`, Backups): the app asks the desktop shell to describe
 * the backup folder, let the user pick it, list it, write a backup's partial file, commit it
 * under its final name, read a backup, and delete a backup or a partial file. The main process
 * keeps the folder's path itself and touches nothing outside it: every message names a file,
 * never a path, and only a backup's name (`backup-names.ts`). Every answer is a
 * {@link BackupReply}, validated again where it arrives in the app.
 * @module
 */

import * as v from 'valibot';
import { isBackupName, isPartialBackupName, MAXIMUM_BACKUP_BYTES } from './backup-names.ts';
import { bridgeVersionSchema } from './contract.ts';

/** The most names a listing returns: the newest, should a folder ever hold more backups. */
export const MAXIMUM_LISTED_BACKUPS = 5000;

/** The longest path of a folder shown to the user, in UTF-16 code units. */
const MAXIMUM_FOLDER_NAME_LENGTH = 4096;

/** Validates a backup's name. */
export const backupNameSchema = v.pipe(v.string(), v.check(isBackupName, 'not a backup name'));

/** Validates a backup's name or its partial file's name. */
export const backupOrPartialNameSchema = v.pipe(
	v.string(),
	v.check(
		(name) => isBackupName(name) || isPartialBackupName(name),
		'not a backup or partial file name'
	)
);

/** Why an operation on the backup folder failed. */
export const backupFolderErrorSchema = v.strictObject({
	kind: v.picklist([
		'noFolder',
		'folderMissing',
		'permissionDenied',
		'full',
		'notFound',
		'tooLarge',
		'failed'
	])
});

/** A validated {@link backupFolderErrorSchema}. */
export type BackupFolderError = v.InferOutput<typeof backupFolderErrorSchema>;

/** The backup folder: none yet, or the one the user picked, with what keeps it from being used. */
export const folderDescriptionSchema = v.variant('kind', [
	v.strictObject({ kind: v.literal('none') }),
	v.strictObject({
		kind: v.literal('picked'),
		name: v.pipe(v.string(), v.minLength(1), v.maxLength(MAXIMUM_FOLDER_NAME_LENGTH)),
		problem: v.optional(v.picklist(['folderMissing', 'permissionDenied']))
	})
]);

/** A validated {@link folderDescriptionSchema}. */
export type FolderDescription = v.InferOutput<typeof folderDescriptionSchema>;

/** The schema of an answer whose value `Value` validates. */
export type BackupReplySchema<Value extends v.GenericSchema> = v.VariantSchema<
	'ok',
	[
		v.StrictObjectSchema<
			{ readonly ok: v.LiteralSchema<true, undefined>; readonly value: Value },
			undefined
		>,
		v.StrictObjectSchema<
			{
				readonly ok: v.LiteralSchema<false, undefined>;
				readonly error: typeof backupFolderErrorSchema;
			},
			undefined
		>
	],
	undefined
>;

/** The answer of every backup message: its value, or why it failed. */
export function backupReplySchema<Value extends v.GenericSchema>(
	value: Value
): BackupReplySchema<Value> {
	return v.variant('ok', [
		v.strictObject({ ok: v.literal(true), value }),
		v.strictObject({ ok: v.literal(false), error: backupFolderErrorSchema })
	]);
}

/** An answer: a value, or why the operation failed. */
export type BackupReply<Value> =
	| { readonly ok: true; readonly value: Value }
	| { readonly ok: false; readonly error: BackupFolderError };

/** What each message's answer holds. */
export const backupReplyValueSchemas = {
	describe: folderDescriptionSchema,
	/** `undefined` when the user cancelled the picker. */
	pick: v.optional(folderDescriptionSchema),
	list: v.pipe(v.array(backupOrPartialNameSchema), v.maxLength(MAXIMUM_LISTED_BACKUPS)),
	writePartial: v.optional(v.undefined()),
	commit: v.optional(v.undefined()),
	read: v.pipe(v.string(), v.maxLength(MAXIMUM_BACKUP_BYTES)),
	delete: v.optional(v.undefined())
} as const;

/** Preload to main: one operation on the backup folder. */
export const backupMessageSchema = v.variant('type', [
	v.strictObject({ type: v.literal('describeBackupFolder'), version: bridgeVersionSchema }),
	v.strictObject({ type: v.literal('pickBackupFolder'), version: bridgeVersionSchema }),
	v.strictObject({ type: v.literal('listBackups'), version: bridgeVersionSchema }),
	v.strictObject({
		type: v.literal('writeBackupPartial'),
		version: bridgeVersionSchema,
		name: backupNameSchema,
		// A UTF-16 code unit is at least one byte: the main process checks the bytes.
		text: v.pipe(v.string(), v.maxLength(MAXIMUM_BACKUP_BYTES))
	}),
	v.strictObject({
		type: v.literal('commitBackup'),
		version: bridgeVersionSchema,
		name: backupNameSchema
	}),
	v.strictObject({
		type: v.literal('readBackup'),
		version: bridgeVersionSchema,
		name: backupNameSchema
	}),
	v.strictObject({
		type: v.literal('deleteBackup'),
		version: bridgeVersionSchema,
		name: backupOrPartialNameSchema
	})
]);

/** A validated {@link backupMessageSchema} message. */
export type BackupMessage = v.InferOutput<typeof backupMessageSchema>;

/** Main to preload: the app is closing; the page answers once its last backup is written. */
export const appClosingMessageSchema = v.strictObject({
	type: v.literal('appClosing'),
	version: bridgeVersionSchema
});

/** A validated {@link appClosingMessageSchema} message. */
export type AppClosingMessage = v.InferOutput<typeof appClosingMessageSchema>;

/** Preload to main: the page is done with what it had to do before closing. */
export const readyToCloseMessageSchema = v.strictObject({
	type: v.literal('readyToClose'),
	version: bridgeVersionSchema
});

/** A validated {@link readyToCloseMessageSchema} message. */
export type ReadyToCloseMessage = v.InferOutput<typeof readyToCloseMessageSchema>;
