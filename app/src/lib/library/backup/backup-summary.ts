/**
 * What a backup holds, in short: when it was made, by which device, and how many progress and
 * watchlist entries it has. Restore lists backups with it, and a backup just written is checked
 * through it: the file is read back, and only a summary that validated in full counts. Making one
 * parses and validates the whole file; `backup-checker.ts` does it off the main thread.
 * @module
 */

import * as v from 'valibot';
import { failure, success, type Result } from '#lib/result.ts';
import { timestampSchema, type Timestamp } from '../timestamp.ts';
import { parseBackup, type BackupReadError } from './backup-format.ts';
import { deviceIdSchema, type DeviceId } from './device-id.ts';

/** What a backup holds, in short. */
export interface BackupSummary {
	readonly madeAt: Timestamp;
	readonly deviceId: DeviceId;
	readonly progressCount: number;
	readonly watchlistCount: number;
}

/** Validates a summary, as it arrives from the worker. */
export const backupSummarySchema = v.strictObject({
	madeAt: timestampSchema,
	deviceId: deviceIdSchema,
	progressCount: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
	watchlistCount: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
});

/** Validates why a backup couldn't be read, as it arrives from the worker. */
export const backupReadErrorSchema = v.variant('kind', [
	v.strictObject({ kind: v.literal('tooLarge') }),
	v.strictObject({ kind: v.literal('notBackup') }),
	v.strictObject({
		kind: v.literal('otherVersion'),
		found: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
		expected: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
	}),
	v.strictObject({ kind: v.literal('invalid') })
]);

/** The summary of the backup `text` holds, or why it isn't one this app reads. */
export function summarizeBackup(text: string): Result<BackupSummary, BackupReadError> {
	const backup = parseBackup(text);
	if (!backup.ok) return backup;
	const { madeAt, deviceId, library } = backup.value;
	return success({
		madeAt,
		deviceId,
		progressCount: library.progress.length,
		watchlistCount: library.watchlist.length
	});
}

/** A summary's result as the worker sends it, validated where it arrives. */
export const summaryResultSchema = v.variant('ok', [
	v.strictObject({ ok: v.literal(true), value: backupSummarySchema }),
	v.strictObject({ ok: v.literal(false), error: backupReadErrorSchema })
]);

/** `result`, validated as a summary's result; `undefined` when it isn't one. */
export function readSummaryResult(
	result: unknown
): Result<BackupSummary, BackupReadError> | undefined {
	const parsed = v.safeParse(summaryResultSchema, result);
	if (!parsed.success) return undefined;
	return parsed.output.ok ? success(parsed.output.value) : failure(parsed.output.error);
}
