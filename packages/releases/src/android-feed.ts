/**
 * The Android update feed, `android.json` in the app path's folder of the download bucket
 * (`app-path.ts`): the latest release's
 * APK, as the release recipe writes it and the Android app's plugin reads it (natively, never
 * the page). This module owns its format (name, version 0, schema); the plugin's Kotlin is held
 * to the same rules by the shared cases in `android-feed-cases.json`, which its JVM tests run.
 *
 * The APK's URL must be exactly `{base}/{versionName}/{file}.apk`, where the base is the app
 * path's folder (`{download origin}/{app path}`), and the version
 * code must be the one derived from the version name, so a feed can neither send the app
 * elsewhere nor claim a version it isn't.
 * @module
 */

import * as v from 'valibot';
import { androidVersionCode, versionSchema, type Version } from './version.ts';

/** The feed's format name. */
export const ANDROID_FEED_FORMAT = 'stargazing-android-update';

/** The one version of the format the release recipe writes and the app reads. */
export const ANDROID_FEED_VERSION = 0;

/** The feed's file name, in the app path's folder. */
export const ANDROID_FEED_FILE_NAME = 'android.json';

/** The largest APK the app downloads, 512 MiB: the APK is far smaller. */
export const MAX_APK_SIZE = 512 * 1024 ** 2;

/** An APK's file name: a plain file name ending in `.apk`. */
const APK_FILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}\.apk$/;

const feedSchema = v.strictObject({
	format: v.literal(ANDROID_FEED_FORMAT),
	version: v.literal(ANDROID_FEED_VERSION),
	versionCode: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
	versionName: versionSchema,
	url: v.string(),
	size: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(MAX_APK_SIZE)),
	sha256: v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/, 'expected 64 lower-case hex digits'))
});

/** A validated Android update feed. */
export type AndroidFeed = v.InferOutput<typeof feedSchema>;

/** Whether `url` is an APK of `versionName` in the folder at `base`, and nothing else. */
function isApkUrl(url: string, base: string, versionName: string): boolean {
	const prefix = `${base}/${versionName}/`;
	return url.startsWith(prefix) && APK_FILE_PATTERN.test(url.slice(prefix.length));
}

/**
 * The feed for the APK `file` of release `version` in the folder at `base` (the app path's).
 *
 * @throws {Error} When the file name isn't an APK's; the release recipe checks every name first.
 */
export function androidFeed(
	base: string,
	version: Version,
	apk: { readonly file: string; readonly size: number; readonly sha256: string }
): AndroidFeed {
	const feed = {
		format: ANDROID_FEED_FORMAT,
		version: ANDROID_FEED_VERSION,
		versionCode: androidVersionCode(version),
		versionName: version,
		url: `${base}/${version}/${apk.file}`,
		size: apk.size,
		sha256: apk.sha256
	} as const;
	const result = parseAndroidFeed(feed, base);
	if (!result.ok) throw new Error(result.error);
	return result.value;
}

/** A feed's text, as the release recipe uploads it. */
export function androidFeedText(feed: AndroidFeed): string {
	return `${JSON.stringify(feed, null, '\t')}\n`;
}

/** The result of {@link parseAndroidFeed}. */
export type AndroidFeedResult =
	| { readonly ok: true; readonly value: AndroidFeed }
	| { readonly ok: false; readonly error: string };

const headerSchema = v.object({ format: v.unknown(), version: v.unknown() });

/** Validates a parsed feed in full, for the folder at `base` (the app path's). */
export function parseAndroidFeed(value: unknown, base: string): AndroidFeedResult {
	const header = v.safeParse(headerSchema, value);
	if (!header.success || header.output.format !== ANDROID_FEED_FORMAT) {
		return { ok: false, error: `not a ${ANDROID_FEED_FORMAT} feed` };
	}
	if (header.output.version !== ANDROID_FEED_VERSION) {
		return {
			ok: false,
			error: `Android feed version ${JSON.stringify(header.output.version)} is not supported: only version ${String(ANDROID_FEED_VERSION)} is read`
		};
	}
	const result = v.safeParse(feedSchema, value);
	if (!result.success) {
		const issue = result.issues[0];
		return { ok: false, error: `${v.getDotPath(issue) ?? 'feed'}: ${issue.message}` };
	}
	const feed = result.output;
	if (feed.versionCode !== androidVersionCode(feed.versionName)) {
		return { ok: false, error: 'versionCode: not the code of versionName' };
	}
	if (!isApkUrl(feed.url, base, feed.versionName)) {
		return { ok: false, error: `url: not an APK of ${feed.versionName} in ${base}` };
	}
	return { ok: true, value: feed };
}
