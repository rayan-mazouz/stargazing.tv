/**
 * Tests of the Backups section's rules: when a backup folder counts as set up, and when automatic
 * backups may be turned on or off.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isFolderSetUp, mayTurnAutomatic } from './backup-section.svelte.ts';

describe('isFolderSetUp', () => {
	it('counts a folder that can’t be used as set up, and no folder as not', () => {
		const picked = { kind: 'picked', name: 'Backups' } as const;
		expect(isFolderSetUp({ kind: 'described', description: picked })).toBe(true);
		for (const problem of ['folderMissing', 'permissionDenied'] as const) {
			const description = { ...picked, problem };
			expect(isFolderSetUp({ kind: 'described', description })).toBe(true);
		}
		const documents = {
			kind: 'documents',
			writeAccess: 'needsPermission',
			earlierInstalls: 'hidden'
		} as const;
		expect(isFolderSetUp({ kind: 'described', description: documents })).toBe(true);
		expect(isFolderSetUp({ kind: 'failed', error: { kind: 'failed' } })).toBe(true);
		expect(isFolderSetUp({ kind: 'described', description: { kind: 'none' } })).toBe(false);
		expect(isFolderSetUp({ kind: 'unsupported' })).toBe(false);
	});
});

describe('mayTurnAutomatic', () => {
	it('turns automatic backups on only when backups can be made, and off always', () => {
		expect(mayTurnAutomatic(true, true)).toBe(true);
		expect(mayTurnAutomatic(true, false)).toBe(false);
		expect(mayTurnAutomatic(false, true)).toBe(true);
		expect(mayTurnAutomatic(false, false)).toBe(true);
	});
});
