/**
 * The app's version numbers: `major.minor.patch`, without leading zeros, each part at most 999 so
 * that Android's version code, derived from it, keeps the same order. The release recipe refuses
 * a version that isn't greater than the published one, and automatic releases bump the patch
 * number (`AGENTS.md`, Distribution and updates).
 * @module
 */

import * as v from 'valibot';

/** The largest value of each part of a version. */
export const MAX_VERSION_PART = 999;

/** A version number as written: `major.minor.patch`, without leading zeros, each part ≤ 999. */
export const VERSION_PATTERN = /^(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})$/;

/** A valid version, as text. */
export const versionSchema = v.pipe(
	v.string(),
	v.regex(VERSION_PATTERN, 'expected a version: major.minor.patch, each part from 0 to 999'),
	v.brand('Version')
);

/** A version that passed {@link versionSchema}. */
export type Version = v.InferOutput<typeof versionSchema>;

/** The version of builds made outside a release (development and test builds). */
export const DEVELOPMENT_VERSION = v.parse(versionSchema, '0.0.0');

/** `text` as a {@link Version}, or `undefined` when it isn't one. */
export function parseVersion(text: string): Version | undefined {
	const result = v.safeParse(versionSchema, text);
	return result.success ? result.output : undefined;
}

/** The three parts of `version`. */
function parts(version: Version): readonly [number, number, number] {
	const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
	return [major, minor, patch];
}

/**
 * Android's version code for `version`: `major × 1,000,000 + minor × 1,000 + patch`, so codes
 * order as versions do. The development version's is 0, which no release has.
 */
export function androidVersionCode(version: Version): number {
	const [major, minor, patch] = parts(version);
	return major * 1_000_000 + minor * 1_000 + patch;
}

/** Negative when `a` is older than `b`, zero when equal, positive when newer. */
export function compareVersions(a: Version, b: Version): number {
	return androidVersionCode(a) - androidVersionCode(b);
}

/**
 * The version after `version` with its patch number bumped, or `undefined` when the patch number
 * is already {@link MAX_VERSION_PART} (the owner then bumps the minor number).
 */
export function nextPatchVersion(version: Version): Version | undefined {
	const [major, minor, patch] = parts(version);
	return parseVersion(`${String(major)}.${String(minor)}.${String(patch + 1)}`);
}
