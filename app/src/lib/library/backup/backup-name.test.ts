/**
 * Tests of backup names and device ids: the name a backup gets, what a name says, and which names
 * belong to a device.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { at } from '../fixtures/entries.ts';
import { backupName, isBackupOf, isPartialOf, parseBackupName } from './backup-name.ts';
import { deviceIdSchema, newDeviceId, type DeviceId } from './device-id.ts';

function device(text: string): DeviceId {
	return v.parse(deviceIdSchema, text);
}

const THIS_DEVICE = device('0a1b2c3d');
const OTHER_DEVICE = device('zzzzzzzz');

describe('backupName', () => {
	it('names a backup by its UTC time, to the second, and its device', () => {
		expect(backupName(at('2026-12-07T09:05:03.999Z'), THIS_DEVICE)).toBe(
			'stargazing-backup-2026-12-07T09-05-03Z-0a1b2c3d.json'
		);
	});

	it('gives names that sort by time', () => {
		const names = [
			backupName(at('2026-12-07T10:00:00.000Z'), THIS_DEVICE),
			backupName(at('2025-01-31T23:59:59.000Z'), THIS_DEVICE),
			backupName(at('2026-12-07T09:59:59.000Z'), THIS_DEVICE)
		];
		expect(names.toSorted()).toEqual([names[1], names[2], names[0]]);
	});
});

describe('parseBackupName', () => {
	it('reads the time and the device back', () => {
		expect(parseBackupName('stargazing-backup-2026-12-07T09-05-03Z-0a1b2c3d.json')).toEqual({
			madeAt: at('2026-12-07T09:05:03.000Z'),
			deviceId: THIS_DEVICE
		});
	});

	it.each([
		'stargazing-backup-2026-13-07T09-05-03Z-0a1b2c3d.json',
		'stargazing-backup-2026-02-30T09-05-03Z-0a1b2c3d.json',
		'stargazing-backup-2026-12-07T24-05-03Z-0a1b2c3d.json',
		'stargazing-backup-2026-12-07T09-60-03Z-0a1b2c3d.json',
		'stargazing-backup-2026-12-07T09-05-03Z-0a1b2c3d.json.partial',
		'stargazing-backup-2026-12-07T09-05-03Z-0a1b2c3d (1).json',
		'notes.txt'
	])('refuses %j', (name) => {
		expect(parseBackupName(name)).toBeUndefined();
	});
});

describe('isBackupOf and isPartialOf', () => {
	const name = 'stargazing-backup-2026-12-07T09-05-03Z-0a1b2c3d.json';

	it("tells this device's backups and partial files from another device's", () => {
		expect(isBackupOf(name, THIS_DEVICE)).toBe(true);
		expect(isBackupOf(name, OTHER_DEVICE)).toBe(false);
		expect(isPartialOf(`${name}.partial`, THIS_DEVICE)).toBe(true);
		expect(isPartialOf(`${name}.partial`, OTHER_DEVICE)).toBe(false);
		expect(isPartialOf(name, THIS_DEVICE)).toBe(false);
		expect(isBackupOf(`${name}.partial`, THIS_DEVICE)).toBe(false);
	});
});

describe('newDeviceId', () => {
	it('maps each random byte to one character by its low five bits', () => {
		const id = newDeviceId((bytes) => {
			bytes.set([0, 1, 31, 32, 63, 255, 10, 17]);
		});
		expect(id).toBe('01z0zzah');
	});

	it('draws a valid id from the system', () => {
		expect(v.is(deviceIdSchema, newDeviceId())).toBe(true);
	});
});
