/**
 * Tests of the Backups section's rules: when a backup folder counts as set up.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isFolderSetUp } from './backup-section.svelte.ts';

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
