/**
 * Tests of when an automatic backup is due: daily and weekly, counted in the user's calendar days.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { at } from '../fixtures/entries.ts';
import { calendarDay, isBackupDue, type ScheduleState } from './backup-schedule.ts';

const DUE_DAILY: ScheduleState = {
	automatic: true,
	frequency: 'daily',
	pendingChanges: true,
	lastSuccessAt: at('2026-12-07T22:30:00.000Z')
};

describe('calendarDay', () => {
	it('counts days since 1970-01-01 in the time zone', () => {
		expect(calendarDay(Date.parse('1970-01-01T23:59:59.000Z'), 'UTC')).toBe(0);
		expect(calendarDay(Date.parse('1970-01-02T00:00:00.000Z'), 'UTC')).toBe(1);
		// 23:30 UTC on 7 December is already 8 December in Paris (UTC+1).
		expect(calendarDay(Date.parse('2026-12-07T23:30:00.000Z'), 'Europe/Paris')).toBe(20_795);
		expect(calendarDay(Date.parse('2026-12-07T23:30:00.000Z'), 'UTC')).toBe(20_794);
		// 03:00 UTC on 8 December is still 7 December in New York (UTC−5).
		expect(calendarDay(Date.parse('2026-12-08T03:00:00.000Z'), 'America/New_York')).toBe(20_794);
	});
});

describe('isBackupDue', () => {
	it('is due on a later calendar day, every day', () => {
		const sameDay = Date.parse('2026-12-07T23:59:00.000Z');
		const nextDay = Date.parse('2026-12-08T00:01:00.000Z');
		expect(isBackupDue(DUE_DAILY, sameDay, 'UTC')).toBe(false);
		expect(isBackupDue(DUE_DAILY, nextDay, 'UTC')).toBe(true);
	});

	it('counts days where the user is', () => {
		// 22:30 UTC on 7 December is 8 December, 07:30, in Tokyo; 23:00 UTC is still the 8th.
		expect(isBackupDue(DUE_DAILY, Date.parse('2026-12-07T23:00:00.000Z'), 'Asia/Tokyo')).toBe(
			false
		);
		expect(isBackupDue(DUE_DAILY, Date.parse('2026-12-08T15:00:00.000Z'), 'Asia/Tokyo')).toBe(true);
	});

	it('is due seven calendar days later, every week', () => {
		const weekly: ScheduleState = { ...DUE_DAILY, frequency: 'weekly' };
		expect(isBackupDue(weekly, Date.parse('2026-12-13T23:59:00.000Z'), 'UTC')).toBe(false);
		expect(isBackupDue(weekly, Date.parse('2026-12-14T00:00:00.000Z'), 'UTC')).toBe(true);
	});

	it('is never due without a change, or with automatic backups off', () => {
		const later = Date.parse('2026-12-20T12:00:00.000Z');
		expect(isBackupDue({ ...DUE_DAILY, pendingChanges: false }, later, 'UTC')).toBe(false);
		expect(isBackupDue({ ...DUE_DAILY, automatic: false }, later, 'UTC')).toBe(false);
	});

	it('is due at once before the first backup', () => {
		const first: ScheduleState = { ...DUE_DAILY, lastSuccessAt: undefined };
		expect(isBackupDue(first, Date.parse('2026-12-07T22:31:00.000Z'), 'UTC')).toBe(true);
	});

	it('is due when the clock went back before the last backup', () => {
		expect(isBackupDue(DUE_DAILY, Date.parse('2026-12-01T12:00:00.000Z'), 'UTC')).toBe(true);
	});
});
