/**
 * Which releases' files outlive a release (`AGENTS.md`, Distribution and updates): the release
 * itself, the release it replaced (the version `release.json` named when it was published, for a
 * download page opened before and an update already under way), and every version a feed named
 * then (a release that failed after its feeds reached the apps has apps downloading its files).
 * `publish` works them out before it uploads anything and hands them to `delete-older` as text
 * (`1.4.0,1.4.1`; empty before the first release), which `delete-older` reads back. Every other
 * version folder is deleted: never chosen by which folders the bucket happens to hold. Pure, so
 * the rule is tested alone.
 * @module
 */

import type { Published } from '@stargazing/releases/published-release';
import { compareVersions, parseVersion, type Version } from '@stargazing/releases/version';

/** The versions whose files release `released` keeps, besides its own, as `published` was before it. */
export function replacedVersions(released: Version, published: Published): readonly Version[] {
	const kept = new Set(published.feeds);
	if (published.manifest !== undefined) kept.add(published.manifest.release);
	kept.delete(released);
	return [...kept].sort(compareVersions);
}

/** `versions` as the text `publish` hands `delete-older`. */
export function keptVersionsText(versions: readonly Version[]): string {
	return versions.join(',');
}

/** The result of {@link parseKeptVersions}. */
export type KeptVersionsResult =
	| { readonly ok: true; readonly value: readonly Version[] }
	| { readonly ok: false; readonly error: string };

/** The versions in `text` ({@link keptVersionsText}), or why it isn't such a list. */
export function parseKeptVersions(text: string): KeptVersionsResult {
	if (text === '') return { ok: true, value: [] };
	const versions: Version[] = [];
	for (const part of text.split(',')) {
		const version = parseVersion(part);
		if (version === undefined) {
			return { ok: false, error: `${JSON.stringify(part)} is not a version` };
		}
		versions.push(version);
	}
	return { ok: true, value: versions };
}

/**
 * The keys among `keys` (each `{path}/…`, `path` being the app path) that belong to a version
 * folder other than `released`'s and `kept`'s. Files at the root (the feeds, the manifest) and
 * anything not in a version folder are never chosen.
 */
export function keysToDelete(
	keys: readonly string[],
	path: string,
	released: Version,
	kept: readonly Version[]
): readonly string[] {
	const keep = new Set<Version>([released, ...kept]);
	return keys.filter((key) => {
		if (!key.startsWith(`${path}/`)) return false;
		const [folder, file] = key.slice(path.length + 1).split('/');
		if (file === undefined) return false;
		const version = parseVersion(folder ?? '');
		return version !== undefined && !keep.has(version);
	});
}
