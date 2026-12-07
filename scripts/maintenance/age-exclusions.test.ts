/**
 * Tests of the minimum release age exceptions: reading the list, removing entries with the
 * comments left without entries, and regrouping the versions an audit fix let through.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { listAgeExclusions, regroupAgeExclusions, removeAgeExclusions } from './age-exclusions.ts';

const WORKSPACE = `packages:
  - app

minimumReleaseAge: 10080
minimumReleaseAgeExclude:
  # Owner-announced horizon-design release (2026-12-06).
  - horizon-design@3.0.1
  # Locked before the rule.
  # Expires 2026-12-12.
  - '@babel/runtime@7.29.17'
  - vite@8.4.1

allowBuilds:
  esbuild: true
`;

describe('listAgeExclusions', () => {
	it('reads every entry with its package and version, quotes removed', () => {
		expect(listAgeExclusions(WORKSPACE)).toStrictEqual([
			{ entry: 'horizon-design@3.0.1', name: 'horizon-design', version: '3.0.1' },
			{ entry: '@babel/runtime@7.29.17', name: '@babel/runtime', version: '7.29.17' },
			{ entry: 'vite@8.4.1', name: 'vite', version: '8.4.1' }
		]);
	});

	it('reads an entry without a version, and a file without the list', () => {
		const workspace = 'minimumReleaseAgeExclude:\n  - "horizon-*"\n';
		expect(listAgeExclusions(workspace)).toStrictEqual([
			{ entry: 'horizon-*', name: 'horizon-*', version: undefined }
		]);
		expect(listAgeExclusions('packages:\n  - app\n')).toStrictEqual([]);
	});
});

describe('removeAgeExclusions', () => {
	it('keeps the comment of a group that still has entries', () => {
		expect(removeAgeExclusions(WORKSPACE, new Set(['vite@8.4.1']))).toBe(`packages:
  - app

minimumReleaseAge: 10080
minimumReleaseAgeExclude:
  # Owner-announced horizon-design release (2026-12-06).
  - horizon-design@3.0.1
  # Locked before the rule.
  # Expires 2026-12-12.
  - '@babel/runtime@7.29.17'

allowBuilds:
  esbuild: true
`);
	});

	it('removes the comment of a group left empty', () => {
		const removed = new Set(['@babel/runtime@7.29.17', 'vite@8.4.1']);
		expect(removeAgeExclusions(WORKSPACE, removed)).toBe(`packages:
  - app

minimumReleaseAge: 10080
minimumReleaseAgeExclude:
  # Owner-announced horizon-design release (2026-12-06).
  - horizon-design@3.0.1

allowBuilds:
  esbuild: true
`);
	});

	it('removes the key and its comment when the list is left empty', () => {
		const removed = new Set(['horizon-design@3.0.1', '@babel/runtime@7.29.17', 'vite@8.4.1']);
		const workspace = WORKSPACE.replace(
			'minimumReleaseAgeExclude:',
			'# The exceptions.\nminimumReleaseAgeExclude:'
		);
		expect(removeAgeExclusions(workspace, removed)).toBe(`packages:
  - app

minimumReleaseAge: 10080

allowBuilds:
  esbuild: true
`);
	});
});

describe('regroupAgeExclusions', () => {
	it('moves entries to a group of their own at the end, under the comment', () => {
		const workspace = WORKSPACE.replace('  - vite@8.4.1\n', '  - vite@8.4.1\n  - tar@8.0.2\n');
		const comment = 'Fixes GHSA-aaaa-bbbb-cccc (pnpm audit), 2026-12-14.';
		expect(regroupAgeExclusions(workspace, new Set(['tar@8.0.2']), comment)).toBe(`packages:
  - app

minimumReleaseAge: 10080
minimumReleaseAgeExclude:
  # Owner-announced horizon-design release (2026-12-06).
  - horizon-design@3.0.1
  # Locked before the rule.
  # Expires 2026-12-12.
  - '@babel/runtime@7.29.17'
  - vite@8.4.1
  # Fixes GHSA-aaaa-bbbb-cccc (pnpm audit), 2026-12-14.
  - tar@8.0.2

allowBuilds:
  esbuild: true
`);
	});
});
