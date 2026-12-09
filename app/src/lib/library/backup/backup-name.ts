/**
 * A backup's file name, built from the moment it was made and the device that made it, and read
 * back from a name found in the backup folder (`@stargazing/bridge/backup-names` holds the shape
 * the shells check too). Names sort by time: the time is UTC with a fixed width.
 * @module
 */

import {
	BACKUP_NAME_EXTENSION,
	BACKUP_NAME_PREFIX,
	DEVICE_ID_LENGTH,
	isBackupName,
	isPartialBackupName,
	PARTIAL_SUFFIX
} from '@stargazing/bridge/backup-names';
import * as v from 'valibot';
import { timestampSchema, type Timestamp } from '../timestamp.ts';
import { deviceIdSchema, type DeviceId } from './device-id.ts';

/** What a backup's name says: when it was made, to the second, and by which device. */
export interface BackupNameParts {
	readonly madeAt: Timestamp;
	readonly deviceId: DeviceId;
}

/** `YYYY-MM-DDTHH-mm-ssZ`, the time of a name. */
const TIME_LENGTH = 20;

/** The name of the backup `deviceId` made at `madeAt` (its milliseconds dropped). */
export function backupName(madeAt: Timestamp, deviceId: DeviceId): string {
	// `toISOString`'s form, `2026-12-07T12:00:00.000Z`, without milliseconds and with dashes.
	const time = `${madeAt.slice(0, 19).replaceAll(':', '-')}Z`;
	return `${BACKUP_NAME_PREFIX}${time}-${deviceId}${BACKUP_NAME_EXTENSION}`;
}

/** What the backup name `name` says, or `undefined` when it isn't a backup's name of a real time. */
export function parseBackupName(name: string): BackupNameParts | undefined {
	if (!isBackupName(name)) return undefined;
	const time = name.slice(BACKUP_NAME_PREFIX.length, BACKUP_NAME_PREFIX.length + TIME_LENGTH);
	const deviceText = name.slice(
		BACKUP_NAME_PREFIX.length + TIME_LENGTH + 1,
		BACKUP_NAME_PREFIX.length + TIME_LENGTH + 1 + DEVICE_ID_LENGTH
	);
	// `2026-12-07T12-00-00Z` back to `2026-12-07T12:00:00.000Z`; a time that doesn't exist
	// (month 13, February 30) fails the timestamp's round trip.
	const iso = `${time.slice(0, 10)}T${time.slice(11, 19).replaceAll('-', ':')}.000Z`;
	const madeAt = v.safeParse(timestampSchema, iso);
	const deviceId = v.safeParse(deviceIdSchema, deviceText);
	if (!madeAt.success || !deviceId.success) return undefined;
	return { madeAt: madeAt.output, deviceId: deviceId.output };
}

/** Whether `name` is a backup's name of `deviceId`'s. */
export function isBackupOf(name: string, deviceId: DeviceId): boolean {
	return parseBackupName(name)?.deviceId === deviceId;
}

/** Whether `name` is the partial file of a backup of `deviceId`'s. */
export function isPartialOf(name: string, deviceId: DeviceId): boolean {
	return isPartialBackupName(name) && isBackupOf(name.slice(0, -PARTIAL_SUFFIX.length), deviceId);
}
