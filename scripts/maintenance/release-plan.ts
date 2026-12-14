/**
 * What Daily maintenance releases (`AGENTS.md`, Daily maintenance), decided from the commits of
 * `main` no release has shipped yet. Pure, so the rules are tested alone; `plan-release.ts` reads
 * the commits from git.
 *
 * - Every day, a refresh of telescope's bundled data (its `crush.wasm`, its anime mapping) no
 *   release has shipped is shipped at once as a hotfix: the published release plus the refreshes
 *   only, whatever else `main` holds. A refresh whose file the published release holds otherwise
 *   than the refresh found it (a milestone not released yet changed it, or brought it) can't
 *   apply there: it waits for a release of `main`, and the other refreshes ship without it.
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
	/**
	 * For a refresh, each file it changes, with the blob it found and the blob it left (`undefined`
	 * for a file it found missing).
	 */
	readonly blobs?: ReadonlyMap<string, { readonly before?: string; readonly after: string }>;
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

/** The daily run's hotfix, and the refreshes it leaves out. */
export interface HotfixPlan {
	readonly plan: ReleasePlan;
	/**
	 * The refreshes that don't apply to the published release (a milestone not released yet
	 * brought or changed their file), which wait for a release of `main`: the run fails on them,
	 * so the owner hears of it.
	 */
	readonly skipped: readonly UnshippedCommit[];
}

/**
 * The hotfix of the daily run: the refreshes no release has shipped, oldest first, that apply to
 * the published release, whose files' blobs `released` gives (`undefined` for a file it lacks).
 * Each is checked against the release as the refreshes before it leave it.
 */
export function planHotfix(
	unshipped: readonly UnshippedCommit[],
	released: (file: string) => string | undefined
): HotfixPlan {
	const state = new Map<string, string | undefined>();
	const blobOf = (file: string): string | undefined =>
		state.has(file) ? state.get(file) : released(file);
	const commits: string[] = [];
	const skipped: UnshippedCommit[] = [];
	for (const commit of unshipped) {
		if (!REFRESH_SUBJECTS.has(commit.subject) || commit.blobs === undefined) continue;
		const blobs = [...commit.blobs];
		if (!blobs.every(([file, { before }]) => blobOf(file) === before)) {
			skipped.push(commit);
			continue;
		}
		for (const [file, { after }] of blobs) state.set(file, after);
		commits.push(commit.sha);
	}
	return {
		plan: commits.length === 0 ? { kind: 'nothing' } : { kind: 'hotfix', commits },
		skipped
	};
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
