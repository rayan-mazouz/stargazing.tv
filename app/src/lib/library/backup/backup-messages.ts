/**
 * What the interface says about backups: why one failed, why one can't be read, which device made
 * one, and when. Every failure kind has its own message.
 * @module
 */

import { formatDateTime, formatInteger } from '#lib/i18n/format.ts';
import { m } from '#lib/i18n/messages/messages.js';
import type { Timestamp } from '../timestamp.ts';
import type { BackupFolderError } from './backup-folder.ts';
import type { RestoreReadError } from './backup-restore.ts';
import type { BackupProblem } from './backup-settings.ts';
import type { BackupSummary } from './backup-summary.ts';
import type { DeviceId } from './device-id.ts';

/** Why a backup wasn't made. */
export function problemMessage(problem: BackupProblem): string {
	switch (problem) {
		case 'noFolder':
			return m.backups_problem_no_folder();
		case 'folderMissing':
			return m.backups_problem_folder_missing();
		case 'permissionDenied':
			return m.backups_problem_permission_denied();
		case 'full':
			return m.backups_problem_full();
		case 'failed':
			return m.backups_problem_failed();
		case 'verificationFailed':
			return m.backups_problem_verification_failed();
		case 'libraryUnread':
			return m.backups_problem_library_unread();
		default: {
			const unknownProblem: never = problem;
			return unknownProblem;
		}
	}
}

/** Why the folder failed an operation. */
export function folderErrorMessage(error: BackupFolderError): string {
	switch (error.kind) {
		case 'notFound':
			return m.backups_read_not_found();
		case 'tooLarge':
			return m.backups_read_too_large();
		case 'noFolder':
		case 'folderMissing':
		case 'permissionDenied':
		case 'full':
		case 'failed':
			return problemMessage(error.kind);
		default: {
			const unknownError: never = error;
			return unknownError;
		}
	}
}

/** Why a backup can't be restored. */
export function readErrorMessage(error: RestoreReadError): string {
	switch (error.kind) {
		case 'notBackup':
			return m.backups_read_not_backup();
		case 'otherVersion':
			return m.backups_read_other_version({
				found: String(error.found),
				expected: String(error.expected)
			});
		case 'invalid':
			return m.backups_read_invalid();
		case 'failed':
			return m.backups_read_failed();
		case 'tooLarge':
		case 'notFound':
		case 'noFolder':
		case 'folderMissing':
		case 'permissionDenied':
		case 'full':
			return folderErrorMessage(error);
		default: {
			const unknownError: never = error;
			return unknownError;
		}
	}
}

/** The device that made a backup: this one, or another, by its id. */
export function deviceName(deviceId: DeviceId, thisDevice: DeviceId): string {
	return deviceId === thisDevice ? m.backups_this_device() : m.backups_device({ id: deviceId });
}

/** A moment of the backups, in the user's local date and time. */
export function backupTime(time: Timestamp): string {
	return formatDateTime(Date.parse(time));
}

/** How many progress and watchlist entries a backup holds. */
export function countsOf(summary: Pick<BackupSummary, 'progressCount' | 'watchlistCount'>): string {
	return m.backups_counts({
		progress: formatInteger(summary.progressCount),
		watchlist: formatInteger(summary.watchlistCount)
	});
}
