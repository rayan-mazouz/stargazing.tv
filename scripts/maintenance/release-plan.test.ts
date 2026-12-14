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

const REFRESH = commit('a1', 'BUILD: refresh crush.wasm', ['packages/telescope/src/crush-wasm.ts']);
const MAPPING = commit('a2', 'BUILD: refresh the anime mapping', [
	'packages/telescope/src/anime-mapping.json'
]);
const DEPENDENCIES = commit('b2', 'BUILD: update dependencies', ['pnpm-lock.yaml', 'package.json']);
const FORMAT = commit('c3', 'STYLE: format with the updated tools', ['app/src/lib/clock.ts']);
const TELESCOPE_FIX = commit('d4', 'FIX: read Nebula’s new playlist', [
	'packages/telescope/src/nebula.ts'
]);
const MILESTONE = commit('e5', 'FEAT: watch together (#9)', ['backend/src/index.ts']);

describe('planHotfix', () => {
	it('ships every unshipped refresh, oldest first, and nothing else', () => {
		const second = commit('f6', REFRESH.subject, REFRESH.files);
		expect(planHotfix([REFRESH, MILESTONE, MAPPING, second])).toEqual({
			kind: 'hotfix',
			commits: ['a1', 'a2', 'f6']
		});
	});

	it('ships nothing without an unshipped refresh', () => {
		expect(planHotfix([DEPENDENCIES, MILESTONE])).toEqual({ kind: 'nothing' });
		expect(planHotfix([])).toEqual({ kind: 'nothing' });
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
