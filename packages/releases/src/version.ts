/**
 * The app's version numbers: `major.minor.patch`, without leading zeros, each part at most 999 so
 * that Android's version code, derived from it, keeps the same order. A release's version reads
 * as its date: `year.month.dayOfRelease`, with the release of that day in the last part's last
 * digit — `26.12.130` is the first release of 13 December 2026, `26.12.131` the second. The
 * release recipe refuses a version that isn't greater than the published one, and automatic
 * releases take the day's next version (`AGENTS.md`, Distribution and updates).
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

/** A day, with its month and its day of month 1-based (a UTC date in the release scripts). */
export interface ReleaseDay {
	readonly year: number;
	readonly month: number;
	readonly day: number;
}

/**
 * The version of a release made on `day`, when `highest` is the highest version the bucket
 * names: `year.month.dayOfRelease` with the release of that day in the last digit — the first
 * release of the day is `…0`, the next `…1`. A day whose ten releases exist, or a bucket ahead
 * of the day's clock, has no version: `undefined`, and the release waits for the owner.
 */
export function nextReleaseVersion(
	day: ReleaseDay,
	highest: Version | undefined
): Version | undefined {
	const year = day.year % 100;
	const firstOfTheDay = day.day * 10;
	const base = parseVersion(`${String(year)}.${String(day.month)}.${String(firstOfTheDay)}`);
	if (base === undefined) return undefined;
	if (highest === undefined) return base;
	const [highestMajor, highestMinor, highestPatch] = parts(highest);
	if (
		highestMajor === year &&
		highestMinor === day.month &&
		highestPatch >= firstOfTheDay &&
		highestPatch <= firstOfTheDay + 9
	) {
		// The day's releases exist: the next digit, until the day's last one.
		return highestPatch === firstOfTheDay + 9
			? undefined
			: parseVersion(`${String(year)}.${String(day.month)}.${String(highestPatch + 1)}`);
	}
	// Another day's version is the highest: the day's first slot, when it is greater than it
	// (a bucket ahead of the clock has no version for the day).
	return compareVersions(base, highest) > 0 ? base : undefined;
}
