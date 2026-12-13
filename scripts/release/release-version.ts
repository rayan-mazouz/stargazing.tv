/**
 * The version rule of the release recipe (`AGENTS.md`, Distribution and updates): a release's
 * version reads as its date (`26.12.130`: the first release of 13 December 2026, the release of
 * the day in the last digit), and is greater than the published one, or than the development
 * version before the first release. Pure, so the rule is tested alone.
 * @module
 */

import {
	compareVersions,
	DEVELOPMENT_VERSION,
	parseVersion,
	type Version
} from '@stargazing/releases/version';

/** The result of {@link checkReleaseVersion}: the version, or why it is refused. */
export type ReleaseVersionResult =
	{ readonly ok: true; readonly value: Version } | { readonly ok: false; readonly error: string };

/**
 * `candidate` as the version of a new release, when `published` is the bucket's (`undefined`
 * before the first release).
 */
export function checkReleaseVersion(
	candidate: string,
	published: Version | undefined
): ReleaseVersionResult {
	const version = parseVersion(candidate);
	if (version === undefined) {
		return {
			ok: false,
			error: `${JSON.stringify(candidate)} is not a version: major.minor.patch, each part from 0 to 999`
		};
	}
	const [, minor = 0, patch = 0] = version.split('.').map(Number);
	// The version reads as its date (year.month.dayOfRelease, the release of that day in the last
	// digit): the month is 1 to 12, and the day with its release digit fills 10 to 319. The
	// development version compares as any version's would, with no date to read.
	if (version !== DEVELOPMENT_VERSION && (minor < 1 || minor > 12 || patch < 10 || patch > 319)) {
		return {
			ok: false,
			error: `${version} is not a release version: year.month.dayOfRelease (26.12.130), the release of the day in the last digit`
		};
	}
	const floor = published ?? DEVELOPMENT_VERSION;
	if (compareVersions(version, floor) <= 0) {
		const what = published === undefined ? 'the development version' : 'the published version';
		return { ok: false, error: `${version} is not greater than ${what}, ${floor}` };
	}
	return { ok: true, value: version };
}
