/**
 * Tests of what Daily maintenance releases: the hotfix of unshipped refreshes, and the weekly
 * release of main only when it holds nothing but maintenance's changes and telescope fixes.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { planHotfix, planWeeklyRelease, type UnshippedCommit } from './release-plan.ts';

function commit(sha: string, subject: string, files: readonly string[]): UnshippedCommit {
	return { sha, subject, files };
}

const CRUSH = 'packages/telescope/src/crush-wasm.ts';
const MAPPING_FILE = 'packages/telescope/src/anime-mapping.json';

/** A refresh of `file`, from the blob `before` to the blob `after`. */
function refresh(sha: string, subject: string, file: string, before: string, after: string) {
	return { ...commit(sha, subject, [file]), blobs: new Map([[file, { before, after }]]) };
}

const REFRESH = refresh('a1', 'BUILD: refresh crush.wasm', CRUSH, 'crush-1', 'crush-2');
const MAPPING = refresh('a2', 'BUILD: refresh the anime mapping', MAPPING_FILE, 'map-1', 'map-2');

/** The published release's blobs: its crush.wasm and anime mapping as the refreshes found them. */
const RELEASED: Readonly<Record<string, string>> = { [CRUSH]: 'crush-1', [MAPPING_FILE]: 'map-1' };
const released = (file: string): string | undefined => RELEASED[file];
const DEPENDENCIES = commit('b2', 'BUILD: update dependencies', ['pnpm-lock.yaml', 'package.json']);
const FORMAT = commit('c3', 'STYLE: format with the updated tools', ['app/src/lib/clock.ts']);
const TELESCOPE_FIX = commit('d4', 'FIX: read Nebula’s new playlist', [
	'packages/telescope/src/nebula.ts'
]);
const MILESTONE = commit('e5', 'FEAT: watch together (#9)', ['backend/src/index.ts']);

describe('planHotfix', () => {
	it('ships every unshipped refresh, oldest first, and nothing else', () => {
		const second = refresh('f6', REFRESH.subject, CRUSH, 'crush-2', 'crush-3');
		expect(planHotfix([REFRESH, MILESTONE, MAPPING, second], released)).toEqual({
			plan: { kind: 'hotfix', commits: ['a1', 'a2', 'f6'] },
			skipped: []
		});
	});

	it('leaves out a refresh that does not apply to the published release, names it, and ships the rest', () => {
		// A milestone not released yet brought the mapping: the release lacks it.
		const lacking = (file: string): string | undefined => (file === CRUSH ? 'crush-1' : undefined);
		expect(planHotfix([MAPPING, REFRESH], lacking)).toEqual({
			plan: { kind: 'hotfix', commits: ['a1'] },
			skipped: [MAPPING]
		});
		// A milestone not released yet changed it.
		const changed = refresh('b3', MAPPING.subject, MAPPING_FILE, 'map-milestone', 'map-3');
		expect(planHotfix([changed], released)).toEqual({
			plan: { kind: 'nothing' },
			skipped: [changed]
		});
		// A refresh after one left out doesn't apply either: it found the file the first left.
		const next = refresh('b4', MAPPING.subject, MAPPING_FILE, 'map-3', 'map-4');
		expect(planHotfix([changed, next], released)).toEqual({
			plan: { kind: 'nothing' },
			skipped: [changed, next]
		});
	});

	it('ships nothing without an unshipped refresh', () => {
		const nothing = { plan: { kind: 'nothing' }, skipped: [] };
		expect(planHotfix([DEPENDENCIES, MILESTONE], released)).toEqual(nothing);
		expect(planHotfix([], released)).toEqual(nothing);
	});
});

describe('planWeeklyRelease', () => {
	it("releases main when it holds only maintenance's changes and telescope fixes", () => {
		expect(planWeeklyRelease([DEPENDENCIES, FORMAT, REFRESH, MAPPING, TELESCOPE_FIX])).toEqual({
			kind: 'main'
		});
	});

	it('waits for the owner when main holds anything else', () => {
		expect(planWeeklyRelease([DEPENDENCIES, MILESTONE])).toEqual({
			kind: 'waitForOwner',
			subjects: ['FEAT: watch together (#9)']
		});
	});

	it('treats a fix that reaches outside telescope, or another kind of change in it, as the owner’s', () => {
		const wideFix = commit('g7', 'FIX: provider names', [
			'packages/telescope/src/a.ts',
			'app/src/b.ts'
		]);
		const telescopeFeature = commit('h8', 'FEAT: a new provider', ['packages/telescope/src/c.ts']);
		expect(planWeeklyRelease([wideFix]).kind).toBe('waitForOwner');
		expect(planWeeklyRelease([telescopeFeature]).kind).toBe('waitForOwner');
	});

	it('releases nothing when everything is shipped', () => {
		expect(planWeeklyRelease([])).toEqual({ kind: 'nothing' });
	});
});
