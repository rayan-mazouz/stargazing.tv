/**
 * Plans Daily maintenance's release (`.github/workflows/maintenance.yml`):
 *
 *   node scripts/maintenance/plan-release.ts hotfix   the daily hotfix of telescope's refreshed data
 *   node scripts/maintenance/plan-release.ts weekly   the weekly release of main
 *
 * Reads the published release from the bucket (`DOWNLOAD_APP_PATH`) and lists the commits of
 * `origin/main` that no release has shipped: those after the published release's tag
 * (`v{version}`) whose change isn't already in it (`git cherry`, which recognizes a refresh a
 * hotfix shipped). `release-plan.ts` decides; this writes to `$GITHUB_OUTPUT`: `action`
 * (`notStarted` before the owner's first release, `nothing`, `hotfix`, `main` or `waitForOwner`),
 * `version` (the version to release: the run's day in UTC with the release of the day in its last
 * digit, or the bucket's highest with its digit bumped — a release that failed after its feeds
 * reached the apps has used its version), `published`, `base` (the commit to release from: the published tag's for a hotfix, main's tip
 * otherwise) and `commits` (a hotfix's, in order). The app path is masked in any error.
 * @module
 */

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { parseAppPath, releaseBaseUrl } from '@stargazing/releases/app-path';
import { publishedVersions } from '@stargazing/releases/published-release';
import { nextReleaseVersion } from '@stargazing/releases/version';
import { productionVariable } from '../production-configuration.ts';
import { maskAppPathInErrors } from '../release/masked-errors.ts';
import {
	planHotfix,
	planWeeklyRelease,
	REFRESH_SUBJECTS,
	type UnshippedCommit
} from './release-plan.ts';

function git(argumentsList: readonly string[]): string {
	return execFileSync('git', argumentsList, { encoding: 'utf8' }).trim();
}

/** The blob of `file` at `revision`, or `undefined` when it has none there. */
function blobAt(revision: string, file: string): string | undefined {
	try {
		return git(['rev-parse', '--quiet', '--verify', `${revision}:${file}`]);
	} catch {
		return undefined;
	}
}

function output(values: Readonly<Record<string, string>>): void {
	const file = process.env['GITHUB_OUTPUT'];
	for (const [name, value] of Object.entries(values)) {
		process.stdout.write(`${name}: ${value}\n`);
		if (file !== undefined && file !== '') appendFileSync(file, `${name}=${value}\n`);
	}
}

maskAppPathInErrors();

const mode = process.argv[2];
if (mode !== 'hotfix' && mode !== 'weekly') throw new Error('usage: plan-release.ts hotfix|weekly');
const appPath = parseAppPath(process.env['DOWNLOAD_APP_PATH'] ?? '');
if (appPath === undefined) throw new Error('DOWNLOAD_APP_PATH is not set to an app path');

const published = await publishedVersions(
	releaseBaseUrl(productionVariable('app', 'PUBLIC_DOWNLOAD_ORIGIN'), appPath)
);
if (!published.ok) throw new Error(`could not read the published release: ${published.error}`);
const release = published.value.manifest?.release;
const highest = published.value.highest ?? release;
if (release === undefined || highest === undefined) {
	output({ action: 'notStarted' });
} else {
	const tag = `v${release}`;
	try {
		git(['rev-parse', '--quiet', '--verify', `refs/tags/${tag}^{commit}`]);
	} catch {
		throw new Error(
			`the published release ${release} has no tag ${tag}: its run's tag job failed. Run that job again, or tag the released commit by hand`
		);
	}
	const notShipped = new Set(
		git(['cherry', tag, 'origin/main'])
			.split('\n')
			.filter((line) => line.startsWith('+ '))
			.map((line) => line.slice(2))
	);
	const unshipped: UnshippedCommit[] = git(['rev-list', '--reverse', `${tag}..origin/main`])
		.split('\n')
		.filter((sha) => notShipped.has(sha))
		.map((sha) => {
			const subject = git(['log', '-1', '--format=%s', sha]);
			const files = git(['diff-tree', '--no-commit-id', '--name-only', '-r', sha])
				.split('\n')
				.filter(Boolean);
			if (!REFRESH_SUBJECTS.has(subject)) return { sha, subject, files };
			const blobs = new Map(
				files.map((file) => {
					const before = blobAt(`${sha}^`, file);
					const after = blobAt(sha, file) ?? '';
					return [file, before === undefined ? { after } : { before, after }];
				})
			);
			return { sha, subject, files, blobs };
		});
	const hotfix = mode === 'hotfix' ? planHotfix(unshipped, (file) => blobAt(tag, file)) : undefined;
	const plan = hotfix?.plan ?? planWeeklyRelease(unshipped);
	const skipped = hotfix?.skipped ?? [];
	// The day the run makes its release on, in UTC: the version reads as its date.
	const now = new Date();
	const version = nextReleaseVersion(
		{ year: now.getUTCFullYear(), month: now.getUTCMonth() + 1, day: now.getUTCDate() },
		highest
	);
	if (version === undefined && plan.kind !== 'nothing') {
		throw new Error(
			`${highest} has the last release digit of its day: the owner releases the next day's version`
		);
	}
	output({
		action: plan.kind,
		published: release,
		version: version ?? '',
		base:
			plan.kind === 'hotfix'
				? git(['rev-parse', `${tag}^{commit}`])
				: git(['rev-parse', 'origin/main']),
		commits: plan.kind === 'hotfix' ? plan.commits.join(' ') : '',
		skipped: skipped.map(({ sha }) => sha).join(' ')
	});
	for (const { sha, subject } of skipped) {
		process.stdout.write(
			`::error::${subject} (${sha.slice(0, 12)}) doesn't apply to ${release}: a milestone not released yet changed its file, so it waits for the owner's release of main\n`
		);
	}
	if (plan.kind === 'waitForOwner') {
		process.stdout.write(
			`::notice::main holds changes the owner releases: ${plan.subjects.join('; ')}\n`
		);
	}
}
