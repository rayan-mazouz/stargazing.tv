/**
 * The backup settings and status of this installation (AGENTS.md, Backups and Device-local
 * settings): the device id, the automatic backups' settings, whether the library changed since
 * the last backup, how the last backups went, and what the user already answered. All of it
 * belongs to this installation: never written to a backup, never restored. The backup folder
 * itself is kept by the shell (`backup-folder.ts`). Stored in the settings store under
 * `backups`.
 * @module
 */

import * as v from 'valibot';
import type { RecordFormat } from '../stored-record.ts';
import { timestampSchema, type Timestamp } from '../timestamp.ts';
import {
	DEFAULT_KEPT_BACKUPS,
	MAXIMUM_KEPT_BACKUPS,
	MINIMUM_KEPT_BACKUPS
} from './backup-rotation.ts';
import { BACKUP_FREQUENCIES, type BackupFrequency } from './backup-schedule.ts';
import { deviceIdSchema, newDeviceId, type DeviceId, type RandomBytes } from './device-id.ts';

/** Why the last backup failed, as the status and the banner tell it. */
export type BackupProblem =
	| 'noFolder'
	| 'folderMissing'
	| 'permissionDenied'
	| 'full'
	| 'failed'
	| 'verificationFailed'
	/** The library on the device couldn't be read: backing up what is in memory would lose it. */
	| 'libraryUnread';

const BACKUP_PROBLEMS = [
	'noFolder',
	'folderMissing',
	'permissionDenied',
	'full',
	'failed',
	'verificationFailed',
	'libraryUnread'
] as const satisfies readonly BackupProblem[];

/** A failed backup: when, and why. */
export interface BackupFailure {
	readonly at: Timestamp;
	readonly problem: BackupProblem;
}

/** The backup settings and status of this installation. */
export interface BackupSettings {
	readonly deviceId: DeviceId;
	/** Whether automatic backups are on. */
	readonly automatic: boolean;
	readonly frequency: BackupFrequency;
	/** How many of this device's backups rotation keeps. */
	readonly keep: number;
	/** Whether the library changed since the last backup. */
	readonly pendingChanges: boolean;
	readonly lastSuccessAt?: Timestamp | undefined;
	/** The last failure since the last success, if any. */
	readonly lastFailure?: BackupFailure | undefined;
	/** How many automatic backups failed since the last success. */
	readonly failuresInARow: number;
	/** Whether the last rotation left files it should have deleted. */
	readonly rotationFailed: boolean;
	/** Whether the user answered the offer to restore a backup found after a reinstall. */
	readonly restoreOfferAnswered: boolean;
	/** Whether the app explained, and asked for, "All files access" (Android without a picker). */
	readonly allFilesAccessAsked: boolean;
}

/** The backup settings of a new installation, with a new device id. */
export function defaultBackupSettings(random?: RandomBytes): BackupSettings {
	return {
		deviceId: newDeviceId(random),
		automatic: false,
		frequency: 'daily',
		keep: DEFAULT_KEPT_BACKUPS,
		pendingChanges: true,
		failuresInARow: 0,
		rotationFailed: false,
		restoreOfferAnswered: false,
		allFilesAccessAsked: false
	};
}

/** Validates a number of backups to keep. */
export const keptBackupsSchema = v.pipe(
	v.number(),
	v.safeInteger(),
	v.minValue(MINIMUM_KEPT_BACKUPS),
	v.maxValue(MAXIMUM_KEPT_BACKUPS)
);

/** The stored format of the backup settings. */
export const BACKUP_SETTINGS_FORMAT: RecordFormat<BackupSettings> = {
	name: 'stargazing.backup-settings',
	version: 0,
	schema: v.object({
		deviceId: deviceIdSchema,
		automatic: v.boolean(),
		frequency: v.picklist(BACKUP_FREQUENCIES),
		keep: keptBackupsSchema,
		pendingChanges: v.boolean(),
		lastSuccessAt: v.optional(timestampSchema),
		lastFailure: v.optional(
			v.object({ at: timestampSchema, problem: v.picklist(BACKUP_PROBLEMS) })
		),
		failuresInARow: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
		rotationFailed: v.boolean(),
		restoreOfferAnswered: v.boolean(),
		allFilesAccessAsked: v.boolean()
	})
};
