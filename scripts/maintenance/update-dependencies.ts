/**
 * Daily maintenance's weekly dependency update (`.github/workflows/maintenance.yml`): removes the
 * expired exceptions to the minimum release age, updates every dependency of every workspace
 * project but the pinned ones (`PINNED_PACKAGES`), then lets through the versions that fix an
 * advisory.
 *
 *   node scripts/maintenance/update-dependencies.ts --latest            to the latest versions
 *   node scripts/maintenance/update-dependencies.ts --minor-and-patch   within each major version
 *
 * Both honour `minimumReleaseAge` (7 days, `pnpm-workspace.yaml`): pnpm picks the newest version
 * old enough. An exception (`minimumReleaseAgeExclude`) whose version is now 7 days old is
 * removed first, with its comment once its group is empty. Then `pnpm audit --fix update` adds
 * the versions that fix a reported advisory to `minimumReleaseAgeExclude`, however young; they
 * get a group of their own, commented with the advisories' ids, and the update runs again so
 * they are installed. `pnpm audit` itself runs afterwards, in its own job.
 *
 * `--latest` is `pnpm update --recursive --latest`, the package manager in `packageManager`
 * included. `--minor-and-patch` widens every exact version to a caret range, runs
 * `pnpm update --recursive` (which moves each within its range and rewrites the range), pins the
 * ranges back to exact versions, and reinstalls so the lockfile records them.
 *
 * Prints what changed, and writes `breaking-updates=true` or `false` to `$GITHUB_OUTPUT` (when
 * set): whether a dependency moved to a new major version, the case where the workflow retries
 * with `--minor-and-patch` after the formatting and tests fail.
 * @module
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as v from 'valibot';
import {
	listAgeExclusions,
	regroupAgeExclusions,
	removeAgeExclusions,
	type AgeExclusion
} from './age-exclusions.ts';
import {
	dependencyChanges,
	ManifestSchema,
	PINNED_PACKAGES,
	pinExact,
	widenToCaret,
	type Manifest
} from './dependencies.ts';

/** How far the update may go. */
type Mode = 'latest' | 'minorAndPatch';

const ProjectListSchema = v.array(v.looseObject({ path: v.string() }));

/** The publish times the registry lists for a package's versions. */
const PackageTimesSchema = v.looseObject({ time: v.record(v.string(), v.string()) });

/** The advisories `pnpm audit --json` reports, by id. */
const AuditReportSchema = v.looseObject({
	advisories: v.record(
		v.string(),
		v.looseObject({ module_name: v.string(), github_advisory_id: v.optional(v.string()) })
	)
});

const WORKSPACE_FILE = 'pnpm-workspace.yaml';

/** `minimumReleaseAge` (10080 minutes), in milliseconds. */
const MINIMUM_RELEASE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const mode = parseMode(process.argv.slice(2));
const manifestPaths = workspaceManifests();
const before = manifestPaths.map(readManifest);

await removeExpiredExclusions();
update(mode);
if (fixAdvisories()) {
	// Versions fixing an advisory were let through: install them where the update can reach them.
	update(mode);
	fixAdvisories();
}
run('pnpm', ['exec', 'prettier', '--write', '--log-level', 'warn', ...manifestPaths]);

const changes = dependencyChanges(
	manifestPaths.map((path) => relative(process.cwd(), path) || 'package.json'),
	before,
	manifestPaths.map(readManifest)
);
for (const change of changes) {
	const kind = change.breaking ? 'major' : 'minor or patch';
	print(`${change.project}: ${change.name} ${change.from} -> ${change.to} (${kind})`);
}
if (changes.length === 0) print('No direct dependency changed.');
const breaking = changes.some((change) => change.breaking);
const outputPath = process.env['GITHUB_OUTPUT'];
if (outputPath !== undefined && outputPath !== '') {
	appendFileSync(outputPath, `breaking-updates=${String(breaking)}\n`);
}

/** The mode the command line asks for; exits with an error when it names none. */
function parseMode(args: readonly string[]): Mode {
	if (args.length === 1 && args[0] === '--latest') return 'latest';
	if (args.length === 1 && args[0] === '--minor-and-patch') return 'minorAndPatch';
	process.stderr.write('Usage: update-dependencies.ts --latest | --minor-and-patch\n');
	process.exit(2);
}

/** Updates every workspace project's dependencies in `mode`. */
function update(updateMode: Mode): void {
	switch (updateMode) {
		case 'latest':
			run('pnpm', [
				'update',
				'--recursive',
				'--latest',
				...PINNED_PACKAGES.map((pattern) => `!${pattern}`)
			]);
			return;
		case 'minorAndPatch':
			rewriteManifests(widenToCaret);
			run('pnpm', ['update', '--recursive']);
			rewriteManifests(pinExact);
			run('pnpm', ['install']);
			return;
		default: {
			const unknown: never = updateMode;
			throw new Error(`unknown mode ${String(unknown)}`);
		}
	}
}

/**
 * Removes the exceptions whose version the registry published at least `minimumReleaseAge` ago:
 * pnpm installs them without the exception now. An entry without a version, or whose publish
 * time can't be read, stays.
 */
async function removeExpiredExclusions(): Promise<void> {
	const workspace = readFileSync(WORKSPACE_FILE, 'utf8');
	const expired = new Set<string>();
	for (const exclusion of listAgeExclusions(workspace)) {
		const published = await publishTime(exclusion);
		if (published !== undefined && Date.now() - published >= MINIMUM_RELEASE_AGE_MS) {
			expired.add(exclusion.entry);
			print(`Exception expired: ${exclusion.entry}`);
		}
	}
	if (expired.size > 0) writeFileSync(WORKSPACE_FILE, removeAgeExclusions(workspace, expired));
}

/** When the registry published an exception's version, in milliseconds since the epoch. */
async function publishTime(exclusion: AgeExclusion): Promise<number | undefined> {
	if (exclusion.version === undefined) return undefined;
	const url = `https://registry.npmjs.org/${exclusion.name.replace('/', '%2F')}`;
	try {
		const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
		if (!response.ok) return undefined;
		const times = v.safeParse(PackageTimesSchema, await response.json());
		const time = times.success ? times.output.time[exclusion.version] : undefined;
		return time === undefined ? undefined : Date.parse(time);
	} catch {
		return undefined;
	}
}

/**
 * Lets through the versions that fix an advisory `pnpm audit` reports, in a group of their own
 * whose comment names the advisories. Returns whether it let any through. Remaining advisories
 * (none fixed yet) are left to the audit job, which fails the run, so the fix's exit code is
 * ignored.
 */
function fixAdvisories(): boolean {
	const advisories = reportedAdvisories();
	const exclusionsBefore = new Set(
		listAgeExclusions(readFileSync(WORKSPACE_FILE, 'utf8')).map(({ entry }) => entry)
	);
	spawnSync('pnpm', ['audit', '--fix', 'update'], { stdio: 'inherit' });
	const workspace = readFileSync(WORKSPACE_FILE, 'utf8');
	const added = listAgeExclusions(workspace).filter(({ entry }) => !exclusionsBefore.has(entry));
	if (added.length === 0) return false;
	const ids = [...new Set(added.flatMap(({ name }) => advisories.get(name) ?? []))];
	const fixes = ids.length === 0 ? 'an advisory' : ids.join(', ');
	const date = new Date().toISOString().slice(0, 10);
	const comment = `Fixes ${fixes} reported by pnpm audit; let through by Daily maintenance on ${date}.`;
	const entries = new Set(added.map(({ entry }) => entry));
	writeFileSync(WORKSPACE_FILE, regroupAgeExclusions(workspace, entries, comment));
	return true;
}

/** The ids of the advisories `pnpm audit` reports, by package name. */
function reportedAdvisories(): ReadonlyMap<string, readonly string[]> {
	const audit = spawnSync('pnpm', ['audit', '--json'], { encoding: 'utf8' });
	const ids = new Map<string, string[]>();
	try {
		const report = v.safeParse(AuditReportSchema, JSON.parse(audit.stdout));
		if (!report.success) return ids;
		for (const [id, advisory] of Object.entries(report.output.advisories)) {
			const list = ids.get(advisory.module_name) ?? [];
			list.push(advisory.github_advisory_id ?? id);
			ids.set(advisory.module_name, list);
		}
	} catch {
		// No JSON report: the comment names no advisory.
	}
	return ids;
}

/** The `package.json` of every workspace project, the root's first. */
function workspaceManifests(): string[] {
	const output = execFileSync('pnpm', ['list', '--recursive', '--depth', '-1', '--json'], {
		encoding: 'utf8'
	});
	const projects = v.parse(ProjectListSchema, JSON.parse(output));
	return projects.map((project) => join(project.path, 'package.json'));
}

/**
 * Reads and validates a manifest. The parsed object itself is returned, not a copy, so writing
 * it back keeps its fields in their order.
 */
function readManifest(path: string): Manifest {
	const manifest: unknown = JSON.parse(readFileSync(path, 'utf8'));
	if (!v.is(ManifestSchema, manifest)) throw new Error(`${path} is not a valid package.json`);
	return manifest;
}

/** Rewrites every workspace manifest through `transform`. */
function rewriteManifests(transform: (manifest: Manifest) => Manifest): void {
	for (const path of manifestPaths) {
		writeFileSync(path, `${JSON.stringify(transform(readManifest(path)), undefined, '\t')}\n`);
	}
}

/** Runs a command in the foreground; exits with its code when it fails. */
function run(command: string, args: readonly string[]): void {
	const result = spawnSync(command, args, { stdio: 'inherit' });
	if (result.status !== 0) process.exit(result.status ?? 1);
}

/** Writes a line to the standard output. */
function print(line: string): void {
	process.stdout.write(`${line}\n`);
}
