/**
 * Tests of rotation on folders that hold more than this device's backups: other devices' backups,
 * partial files, other files, look-alike names and subfolders. Rotation must delete exactly this
 * device's oldest backups beyond the count to keep and its partial files, and nothing else.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { rotate, rotationDeletions } from './backup-rotation.ts';
import { MemoryFolder } from './fixtures/memory-folder.ts';
import { THIS_DEVICE } from './fixtures/backups.ts';

/** This device's backup made on day `day` of December 2026, at noon. */
function own(day: number): string {
	return `stargazing-backup-2026-12-${String(day).padStart(2, '0')}T12-00-00Z-0a1b2c3d.json`;
}

/** Another device's backup made on day `day` of December 2026. */
function others(day: number): string {
	return `stargazing-backup-2026-12-${String(day).padStart(2, '0')}T12-00-00Z-zzzzzzzz.json`;
}

/** Names that look like this device's backups, but aren't. */
const LOOK_ALIKES = [
	'stargazing-backup-2026-12-01T12-00-00Z-0a1b2c3d.json.bak',
	'stargazing-backup-2026-12-01T12-00-00Z-0a1b2c3d (1).json',
	'stargazing-backup-2026-12-01T12-00-00Z-0A1B2C3D.json',
	'Stargazing-backup-2026-12-01T12-00-00Z-0a1b2c3d.json',
	'stargazing-backup-2026-12-01T12-00-00Z-0a1b2c3d.JSON',
	'stargazing-backup-2026-02-30T12-00-00Z-0a1b2c3d.json',
	'stargazing-backup-2026-12-01T12-00-00Z-0a1b2c3d.json.partial.partial',
	'stargazing-backup-2026-12-01T12-00-00Z-0a1b2c3e.json',
	'copy of stargazing-backup-2026-12-01T12-00-00Z-0a1b2c3d.json',
	'stargazing-backup-2026-12-01T12-00-00Z-0a1b2c3d.json/',
	'../stargazing-backup-2026-12-01T12-00-00Z-0a1b2c3d.json',
	'sub/stargazing-backup-2026-12-01T12-00-00Z-0a1b2c3d.json'
];

const OTHER_FILES = ['notes.txt', 'stargazing-settings.json', '.DS_Store', 'desktop.ini'];

/** Subfolders, one named exactly like an old backup of this device's. */
const SUBFOLDERS = [own(2), 'stargazing.tv', 'older backups'];

function folderOf(names: readonly string[]): MemoryFolder {
	return new MemoryFolder(Object.fromEntries(names.map((name) => [name, '{}'])), SUBFOLDERS);
}

describe('rotationDeletions', () => {
	it("keeps this device's newest backups and deletes the older ones", () => {
		const names = [own(1), own(3), own(5), own(4), own(6)];
		expect(rotationDeletions(names, THIS_DEVICE, 3, own(6))).toEqual([own(3), own(1)]);
	});

	it('never deletes the backup just written, even when the clock made it the oldest', () => {
		const names = [own(1), own(3), own(5)];
		expect(rotationDeletions(names, THIS_DEVICE, 1, own(1))).toEqual([own(5), own(3)]);
		expect(rotationDeletions(names, THIS_DEVICE, 2, own(1))).toEqual([own(3)]);
	});

	it("deletes this device's partial files only", () => {
		const names = [
			own(5),
			`${own(4)}.partial`,
			`${others(4)}.partial`,
			`${own(3)}.partial.partial`
		];
		expect(rotationDeletions(names, THIS_DEVICE, 10, own(5))).toEqual([`${own(4)}.partial`]);
	});

	it('keeps at least the backup just written', () => {
		expect(rotationDeletions([own(1), own(2)], THIS_DEVICE, 0, own(2))).toEqual([own(1)]);
	});

	it('counts a name listed twice once', () => {
		expect(rotationDeletions([own(1), own(1), own(2)], THIS_DEVICE, 2, own(2))).toEqual([]);
	});
});

describe('rotate', () => {
	it("deletes exactly this device's old backups and partial files, in a crowded folder", async () => {
		const folder = folderOf([
			...[1, 3, 4, 5, 6].map(own),
			...[1, 2, 3, 4, 5, 6, 7].map(others),
			`${own(2)}.partial`,
			`${others(2)}.partial`,
			...LOOK_ALIKES,
			...OTHER_FILES
		]);
		const result = await rotate(folder, THIS_DEVICE, 2, own(6));
		// The subfolder named like a backup can't be told apart by its name: deleting it fails (the
		// shells never delete a folder), and rotation reports it.
		expect(result).toEqual({
			ok: true,
			value: { deleted: [`${own(2)}.partial`, own(4), own(3), own(1)], failed: [own(2)] }
		});
		expect(folder.deleted()).toEqual([`${own(2)}.partial`, own(4), own(3), own(2), own(1)]);
		expect(folder.subfolders).toEqual(new Set(SUBFOLDERS));
		expect(folder.names()).toEqual(
			[
				own(5),
				own(6),
				...[1, 2, 3, 4, 5, 6, 7].map(others),
				`${others(2)}.partial`,
				...LOOK_ALIKES,
				...OTHER_FILES
			].toSorted()
		);
	});

	it('goes on past a deletion that fails, and reports it', async () => {
		const folder = folderOf([own(1), own(2), own(3), own(4)]);
		folder.fail = (operation, name) =>
			operation === 'delete' && name === own(2) ? { kind: 'permissionDenied' } : undefined;
		const result = await rotate(folder, THIS_DEVICE, 1, own(4));
		expect(result).toEqual({
			ok: true,
			value: { deleted: [own(3), own(1)], failed: [own(2)] }
		});
		expect(folder.names()).toEqual([own(2), own(4)]);
	});

	it('counts a file already gone as deleted', async () => {
		const folder = folderOf([own(2)]);
		const listed = folder.list.bind(folder);
		folder.list = async () => {
			const names = await listed();
			return names.ok ? { ok: true, value: [...names.value, own(1)] } : names;
		};
		expect(await rotate(folder, THIS_DEVICE, 1, own(2))).toEqual({
			ok: true,
			value: { deleted: [own(1)], failed: [] }
		});
	});

	it('deletes nothing when the folder can’t be listed', async () => {
		const folder = folderOf([own(1), own(2)]);
		folder.fail = (operation) => (operation === 'list' ? { kind: 'folderMissing' } : undefined);
		expect(await rotate(folder, THIS_DEVICE, 1, own(2))).toEqual({
			ok: false,
			error: { kind: 'folderMissing' }
		});
		expect(folder.deleted()).toEqual([]);
	});
});
