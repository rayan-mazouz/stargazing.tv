/**
 * The version rule of the release recipe (`AGENTS.md`, Distribution and updates): a release's
 * version is a valid version, greater than the published one, or than the development version
 * before the first release. Pure, so the rule is tested alone.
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
	const floor = published ?? DEVELOPMENT_VERSION;
	if (compareVersions(version, floor) <= 0) {
		const what = published === undefined ? 'the development version' : 'the published version';
		return { ok: false, error: `${version} is not greater than ${what}, ${floor}` };
	}
	return { ok: true, value: version };
}
