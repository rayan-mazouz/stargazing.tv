/**
 * What Daily maintenance releases (`AGENTS.md`, Daily maintenance), decided from the commits of
 * `main` no release has shipped yet. Pure, so the rules are tested alone; `plan-release.ts` reads
 * the commits from git.
 *
 * - Every day, a refresh of telescope's bundled data (its `crush.wasm`, its anime mapping) no
 *   release has shipped is shipped at once as a hotfix: the published release plus the refreshes
 *   only, whatever else `main` holds.
 * - Every week, `main` is released when every change no release has shipped is maintenance's own
 *   (the refreshes, the dependency update and its formatting) or a fix inside `packages/telescope/`;
 *   anything else (a merged milestone) waits for a release the owner starts.
 * @module
 */

/** The subjects of the daily refreshes of telescope's bundled data, which a hotfix ships. */
export const REFRESH_SUBJECTS: ReadonlySet<string> = new Set([
	'BUILD: refresh crush.wasm',
	'BUILD: refresh the anime mapping'
]);

/** Maintenance's own commit subjects. */
export const MAINTENANCE_SUBJECTS: ReadonlySet<string> = new Set([
	...REFRESH_SUBJECTS,
	'BUILD: update dependencies',
	'STYLE: format with the updated tools'
]);

/** A commit of `main` that no release has shipped. */
export interface UnshippedCommit {
	readonly sha: string;
	readonly subject: string;
	/** The files it changes, relative to the repository's root. */
	readonly files: readonly string[];
}

/** What to release. */
export type ReleasePlan =
	| { readonly kind: 'nothing' }
	/** The published release plus these refresh commits, in order. */
	| { readonly kind: 'hotfix'; readonly commits: readonly string[] }
	/** The tip of `main`. */
	| { readonly kind: 'main' }
	/** `main` holds changes only the owner releases. */
	| { readonly kind: 'waitForOwner'; readonly subjects: readonly string[] };

/** Whether `commit` is a fix that changes nothing outside telescope. */
function isTelescopeFix(commit: UnshippedCommit): boolean {
	return (
		commit.subject.startsWith('FIX: ') &&
		commit.files.length > 0 &&
		commit.files.every((file) => file.startsWith('packages/telescope/'))
	);
}

/** The hotfix of the daily run: the refreshes no release has shipped, oldest first. */
export function planHotfix(unshipped: readonly UnshippedCommit[]): ReleasePlan {
	const refreshes = unshipped.filter((commit) => REFRESH_SUBJECTS.has(commit.subject));
	return refreshes.length === 0
		? { kind: 'nothing' }
		: { kind: 'hotfix', commits: refreshes.map((commit) => commit.sha) };
}

/** The weekly run's release of `main`. */
export function planWeeklyRelease(unshipped: readonly UnshippedCommit[]): ReleasePlan {
	if (unshipped.length === 0) return { kind: 'nothing' };
	const others = unshipped.filter(
		(commit) => !MAINTENANCE_SUBJECTS.has(commit.subject) && !isTelescopeFix(commit)
	);
	return others.length === 0
		? { kind: 'main' }
		: { kind: 'waitForOwner', subjects: others.map((commit) => commit.subject) };
}
