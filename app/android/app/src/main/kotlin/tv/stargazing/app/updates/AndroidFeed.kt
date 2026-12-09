/*
 * The Android update feed, android.json in the app path's folder of the download bucket, judged
 * for the installed version: the rules of packages/releases/src/android-feed.ts, which AndroidFeedTest holds this
 * code to with the shared cases of packages/releases/android-feed-cases.json. The APK's URL must
 * be exactly {base}/{versionName}/{file}.apk, where the base is the app path's folder
 * ({download origin}/{app path}), and the version code the one derived from the
 * version name, so a feed can neither send the app elsewhere nor claim a version it isn't.
 */
package tv.stargazing.app.updates

/** The feed's format name. */
const val ANDROID_FEED_FORMAT = "stargazing-android-update"

/** The one version of the format this app reads. */
const val ANDROID_FEED_VERSION = 0L

/** The largest APK the app downloads, 512 MiB: the APK is far smaller. */
const val MAX_APK_SIZE = 512L * 1024 * 1024

/** The feed's fields, all required, no other allowed. */
private val FEED_FIELDS = setOf("format", "version", "versionCode", "versionName", "url", "size", "sha256")

/** A version: major.minor.patch, without leading zeros, each part at most 999. */
private val VERSION_PATTERN = Regex("""(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})""")

/** A plain file name ending in .apk. */
private val APK_FILE_PATTERN = Regex("""[A-Za-z0-9][A-Za-z0-9._-]{0,199}\.apk""")

private val SHA256_PATTERN = Regex("[0-9a-f]{64}")

/** A release's APK, as a valid feed describes it. */
data class AndroidRelease(
    val versionCode: Long,
    val versionName: String,
    val url: String,
    val size: Long,
    val sha256: String,
)

/** What a feed means for the installed version. */
sealed interface FeedVerdict {
    /** A newer release. */
    data class Update(val release: AndroidRelease) : FeedVerdict

    /** Nothing newer than what is installed. */
    data object UpToDate : FeedVerdict

    /** A feed the app refuses, and why. */
    data class Invalid(val reason: String) : FeedVerdict
}

/** The version code of [versionName] (a valid version): major × 1,000,000 + minor × 1,000 + patch. */
fun versionCodeOf(versionName: String): Long {
    val (major, minor, patch) = versionName.split('.').map { it.toLong() }
    return major * 1_000_000 + minor * 1_000 + patch
}

/**
 * Judges [feed] (parsed JSON: maps, lists, strings, longs, doubles, booleans and nulls) read from
 * the folder at [base], for the installed [installedVersionCode].
 */
fun judgeAndroidFeed(feed: Any?, base: String, installedVersionCode: Long): FeedVerdict {
    val fields = feed as? Map<*, *> ?: return FeedVerdict.Invalid("not a JSON object")
    if (fields["format"] != ANDROID_FEED_FORMAT) return FeedVerdict.Invalid("not a $ANDROID_FEED_FORMAT feed")
    if (fields["version"] != ANDROID_FEED_VERSION) {
        return FeedVerdict.Invalid("Android feed version ${fields["version"]} is not supported: only version $ANDROID_FEED_VERSION is read")
    }
    if (fields.keys != FEED_FIELDS) return FeedVerdict.Invalid("expected exactly the fields $FEED_FIELDS")
    val versionCode = fields["versionCode"] as? Long ?: return FeedVerdict.Invalid("versionCode: not an integer")
    val versionName = fields["versionName"] as? String ?: return FeedVerdict.Invalid("versionName: not text")
    val url = fields["url"] as? String ?: return FeedVerdict.Invalid("url: not text")
    val size = fields["size"] as? Long ?: return FeedVerdict.Invalid("size: not an integer")
    val sha256 = fields["sha256"] as? String ?: return FeedVerdict.Invalid("sha256: not text")
    val problem =
        when {
            !VERSION_PATTERN.matches(versionName) -> "versionName: not a version"
            versionCode < 1 || versionCode != versionCodeOf(versionName) -> "versionCode: not the code of versionName"
            !isApkUrl(url, base, versionName) -> "url: not an APK of $versionName in its folder"
            size !in 1..MAX_APK_SIZE -> "size: out of range"
            !SHA256_PATTERN.matches(sha256) -> "sha256: not 64 lower-case hex digits"
            else -> null
        }
    if (problem != null) return FeedVerdict.Invalid(problem)
    if (versionCode <= installedVersionCode) return FeedVerdict.UpToDate
    return FeedVerdict.Update(AndroidRelease(versionCode, versionName, url, size, sha256))
}

/** Whether [url] is an APK in the folder of [versionName] in the folder at [base], and nothing else. */
private fun isApkUrl(url: String, base: String, versionName: String): Boolean {
    val prefix = "$base/$versionName/"
    return url.startsWith(prefix) && APK_FILE_PATTERN.matches(url.substring(prefix.length))
}
