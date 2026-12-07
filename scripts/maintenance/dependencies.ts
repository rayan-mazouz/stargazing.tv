/**
 * The pure parts of Daily maintenance's dependency update (`update-dependencies.ts`): the packages
 * pinned on purpose, reading a workspace manifest's dependencies, widening its exact versions to
 * caret ranges and pinning them back (how the minor-and-patch retry keeps every update within a
 * major version), and listing what an update changed, breaking updates (a new major version)
 * marked.
 * @module
 */

import * as v from 'valibot';

/**
 * Packages the update never moves (AGENTS.md, Daily maintenance), as `pnpm update` patterns:
 * `horizon-design` and its companion `horizon-*` packages, updated by hand when the owner
 * announces a release, and `@bbc/tv-lrud-spatial`, still `0.0.x`.
 */
export const PINNED_PACKAGES = ['horizon-*', '@bbc/tv-lrud-spatial'] as const;

/** Whether `name` is one of `PINNED_PACKAGES`. */
export function isPinned(name: string): boolean {
	return name.startsWith('horizon-') || name === '@bbc/tv-lrud-spatial';
}

/** The dependency sections of a manifest that the update covers. */
export const DEPENDENCY_SECTIONS = [
	'dependencies',
	'devDependencies',
	'optionalDependencies'
] as const;

/** One of `DEPENDENCY_SECTIONS`. */
export type DependencySection = (typeof DEPENDENCY_SECTIONS)[number];

const DEPENDENCY_MAP = v.optional(v.record(v.string(), v.string()));

/** A workspace manifest (`package.json`): the fields the update reads, every other one kept. */
export const ManifestSchema = v.looseObject({
	name: v.optional(v.string()),
	packageManager: v.optional(v.string()),
	dependencies: DEPENDENCY_MAP,
	devDependencies: DEPENDENCY_MAP,
	optionalDependencies: DEPENDENCY_MAP
});

/** A validated workspace manifest. */
export type Manifest = v.InferOutput<typeof ManifestSchema>;

/** An exact version, as the workspace pins every dependency (`savePrefix: ''`). */
const EXACT_VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;

/** A caret range over an exact version, as `widenToCaret` writes them and `pnpm update` keeps them. */
const CARET_RANGE = /^\^(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;

/** The `packageManager` field: the package manager's name, `@`, its exact version. */
const PACKAGE_MANAGER = /^([a-z]+)@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;

/** A version's major, minor and patch numbers, or `undefined` when it isn't an exact version. */
function parseVersion(version: string): readonly [number, number, number] | undefined {
	const match = EXACT_VERSION.exec(version);
	if (match === null) return undefined;
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * Whether moving from `from` to `to` leaves the range `^from`, which npm's semantic versioning
 * reserves for breaking changes: another major version, or for `0.y.z` another minor version,
 * or for `0.0.z` any other version. A version that isn't exact counts as breaking, so it is
 * never let through as a minor or patch update.
 *
 * @example
 * isBreakingUpdate('4.17.20', '4.18.1'); // false
 * isBreakingUpdate('6.0.3', '7.0.2'); // true
 * isBreakingUpdate('0.8.1', '0.9.0'); // true
 */
export function isBreakingUpdate(from: string, to: string): boolean {
	const before = parseVersion(from);
	const after = parseVersion(to);
	if (before === undefined || after === undefined) return true;
	const [major, minor, patch] = before;
	if (major !== after[0]) return true;
	if (major > 0) return false;
	if (minor !== after[1]) return true;
	return minor === 0 && patch !== after[2];
}

/**
 * The manifest with every exact version of its dependency sections widened to a caret range
 * (`1.2.3` to `^1.2.3`), so `pnpm update` without `--latest` moves each one within its major
 * version. Pinned packages (`isPinned`) and other specifiers (`workspace:*`, ranges) are left as
 * they are.
 */
export function widenToCaret(manifest: Manifest): Manifest {
	return mapSections(manifest, (specifier, name) =>
		!isPinned(name) && EXACT_VERSION.test(specifier) ? `^${specifier}` : specifier
	);
}

/**
 * The manifest with every caret range of its dependency sections pinned back to the exact
 * version it starts from (`^1.2.4` to `1.2.4`): `pnpm update` rewrites a caret range to start
 * from the version it resolved, so this is the version installed.
 */
export function pinExact(manifest: Manifest): Manifest {
	return mapSections(manifest, (specifier) => CARET_RANGE.exec(specifier)?.[1] ?? specifier);
}

/** The manifest with `map` applied to every specifier of its dependency sections. */
function mapSections(
	manifest: Manifest,
	map: (specifier: string, name: string) => string
): Manifest {
	const mapped: Manifest = { ...manifest };
	for (const section of DEPENDENCY_SECTIONS) {
		const dependencies = manifest[section];
		if (dependencies === undefined) continue;
		mapped[section] = Object.fromEntries(
			Object.entries(dependencies).map(([name, specifier]) => [name, map(specifier, name)])
		);
	}
	return mapped;
}

/** A dependency whose version an update changed. */
export interface DependencyChange {
	/** The manifest's package name (or its path, when it has none). */
	readonly project: string;
	/** The dependency, or the package manager of `packageManager`. */
	readonly name: string;
	readonly from: string;
	readonly to: string;
	/** Whether the update leaves `^from` (see `isBreakingUpdate`). */
	readonly breaking: boolean;
}

/**
 * Every dependency (and the package manager) whose version changed from `before` to `after`,
 * one manifest at a time, matched by their position in both lists. Removed or added
 * dependencies are left out: an update only moves versions.
 */
export function dependencyChanges(
	projects: readonly string[],
	before: readonly Manifest[],
	after: readonly Manifest[]
): readonly DependencyChange[] {
	return projects.flatMap((project, index) => {
		const old = before[index];
		const updated = after[index];
		if (old === undefined || updated === undefined) return [];
		const versions = (manifest: Manifest): ReadonlyMap<string, string> =>
			new Map([...sectionEntries(manifest), ...packageManagerEntry(manifest)]);
		const newVersions = versions(updated);
		return [...versions(old)].flatMap(([name, from]) => {
			const to = newVersions.get(name);
			if (to === undefined || to === from) return [];
			return [{ project, name, from, to, breaking: isBreakingUpdate(from, to) }];
		});
	});
}

/** The `[name, version]` of every dependency of a manifest, sections merged. */
function sectionEntries(manifest: Manifest): [string, string][] {
	return DEPENDENCY_SECTIONS.flatMap((section) => Object.entries(manifest[section] ?? {}));
}

/** The `[name, version]` of the manifest's package manager, when it declares one. */
function packageManagerEntry(manifest: Manifest): [string, string][] {
	const match = PACKAGE_MANAGER.exec(manifest.packageManager ?? '');
	const [, name, version] = match ?? [];
	return name === undefined || version === undefined ? [] : [[name, version]];
}
