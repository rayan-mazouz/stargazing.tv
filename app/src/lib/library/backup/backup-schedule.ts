/**
 * When an automatic backup is due (AGENTS.md, Backups): automatic backups are on, the library has
 * changed since the last backup, and the last backup is from an earlier day the app was used
 * ("every day"), or at least seven days earlier ("every week"), counted in the user's calendar
 * days. The app has no background execution: the scheduler (`backup-scheduler.ts`) asks this
 * a few minutes after the last change, and when the app is hidden or closed.
 * @module
 */

import type { Timestamp } from '../timestamp.ts';

/** How often automatic backups are made. */
export type BackupFrequency = 'daily' | 'weekly';

/** The frequencies, in the order the settings offer them. */
export const BACKUP_FREQUENCIES: readonly BackupFrequency[] = ['daily', 'weekly'];

/** How long after the last change of the library an automatic backup waits, in milliseconds. */
export const BACKUP_DEBOUNCE_MS = 3 * 60_000;

/** How long after a failed automatic backup the next one waits at least, in milliseconds. */
export const RETRY_AFTER_FAILURE_MS = 10 * 60_000;

/** How many automatic backups fail in a row before the app shows a banner. */
export const FAILURES_BEFORE_BANNER = 3;

/** The calendar days between two backups of each frequency. */
const DAYS_BETWEEN: Readonly<Record<BackupFrequency, number>> = { daily: 1, weekly: 7 };

const MILLISECONDS_PER_DAY = 86_400_000;

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** The calendar day of `time` in `timeZone`, as a count of days since 1970-01-01. */
export function calendarDay(time: number, timeZone: string): number {
	let format = dateFormats.get(timeZone);
	if (format === undefined) {
		format = new Intl.DateTimeFormat('en-US', {
			timeZone,
			year: 'numeric',
			month: 'numeric',
			day: 'numeric'
		});
		dateFormats.set(timeZone, format);
	}
	const parts = new Map(format.formatToParts(time).map((part) => [part.type, part.value]));
	const date = Date.UTC(
		Number(parts.get('year')),
		Number(parts.get('month')) - 1,
		Number(parts.get('day'))
	);
	return Math.floor(date / MILLISECONDS_PER_DAY);
}

/** What decides whether an automatic backup is due. */
export interface ScheduleState {
	readonly automatic: boolean;
	readonly frequency: BackupFrequency;
	readonly pendingChanges: boolean;
	readonly lastSuccessAt?: Timestamp | undefined;
}

/** Whether an automatic backup is due at `time` (milliseconds since the epoch), in `timeZone`. */
export function isBackupDue(state: ScheduleState, time: number, timeZone: string): boolean {
	if (!state.automatic || !state.pendingChanges) return false;
	if (state.lastSuccessAt === undefined) return true;
	const days = calendarDay(time, timeZone) - calendarDay(Date.parse(state.lastSuccessAt), timeZone);
	// A clock set back (a last backup "in the future") counts as due, so backups never stop.
	return days >= DAYS_BETWEEN[state.frequency] || days < 0;
}
