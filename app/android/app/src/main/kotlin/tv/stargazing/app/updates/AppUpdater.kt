/*
 * The app's updates on Android (AGENTS.md, Distribution and updates), for the plugin: reads the
 * Android feed natively from the app path's folder (DownloadOrigin.kt; the page never calls the
 * download origin) and judges it (AndroidFeed.kt);
 * downloads the APK it names into the app's cache, verifying its size and SHA-256 (ApkFile.kt);
 * and hands the verified APK to Android's PackageInstaller, asking it not to require the user's
 * confirmation where Android allows that (Android 12 and later, once this app installed the
 * version that runs). Android then checks the APK is signed with the same key as the installed
 * app. The installer's outcome comes back to InstallStatusReceiver. The app decides when to
 * install (only while nothing plays, `app/src/lib/updates/`).
 *
 * Every method blocks: the plugin calls them on a background thread, one at a time.
 */
package tv.stargazing.app.updates

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.pm.PackageInfoCompat
import org.json.JSONException
import tv.stargazing.app.json.parseJson
import java.io.File
import java.io.IOException

/** The feed's file name, in the app path's folder. */
private const val FEED_FILE_NAME = "android.json"

/** An update step's outcome, as the plugin hands it to the page. */
sealed interface UpdateAnswer {
    data object UpToDate : UpdateAnswer

    data class Available(val release: String) : UpdateAnswer

    data object Downloaded : UpdateAnswer

    data object Installing : UpdateAnswer

    /** [error] is one of the app's update errors (packages/bridge/src/updates.ts). */
    data class Failed(val error: String) : UpdateAnswer
}

/** The app's updater, for [context]'s app. */
class AppUpdater(private val context: Context) {
    /** The release the last check accepted: the only one that may be downloaded. */
    @Volatile private var available: AndroidRelease? = null

    /** The verified APK of [available], once downloaded. */
    @Volatile private var downloaded: File? = null

    private val folder: File get() = File(context.cacheDir, "updates")

    private fun installedVersionCode(): Long =
        PackageInfoCompat.getLongVersionCode(context.packageManager.getPackageInfo(context.packageName, 0))

    /** Reads the feed and judges it for the installed version. */
    fun check(): UpdateAnswer {
        val base = updateFeedBase() ?: return UpdateAnswer.Failed("unavailable")
        val text =
            try {
                readFeed("$base/$FEED_FILE_NAME")
            } catch (error: UnexpectedStatusException) {
                // No feed yet: nothing has been released.
                if (error.status == 404) return UpdateAnswer.UpToDate
                return UpdateAnswer.Failed("network")
            } catch (_: IOException) {
                return UpdateAnswer.Failed("network")
            }
        val feed =
            try {
                parseJson(text)
            } catch (_: JSONException) {
                return UpdateAnswer.Failed("invalidFeed")
            }
        return when (val verdict = judgeAndroidFeed(feed, base, installedVersionCode())) {
            is FeedVerdict.Update -> {
                available = verdict.release
                UpdateAnswer.Available(verdict.release.versionName)
            }
            FeedVerdict.UpToDate -> {
                available = null
                UpdateAnswer.UpToDate
            }
            is FeedVerdict.Invalid -> {
                available = null
                UpdateAnswer.Failed("invalidFeed")
            }
        }
    }

    /** Downloads and verifies the APK the last check accepted, reporting its progress (0 to 1). */
    fun download(onProgress: (Double) -> Unit): UpdateAnswer {
        val release = available ?: return UpdateAnswer.Failed("invalidFeed")
        val target = File(folder, "stargazing-${release.versionName}.apk")
        if (downloaded == target && target.isFile) return UpdateAnswer.Downloaded
        downloaded = null
        // Only the release being downloaded is kept: earlier ones are of no use any more.
        folder.listFiles()?.forEach { it.delete() }
        if (!folder.isDirectory && !folder.mkdirs()) return UpdateAnswer.Failed("download")
        return try {
            when (download(release.url) { writeVerifiedApk(it, release, target, onProgress) }) {
                ApkWrite.VERIFIED -> {
                    downloaded = target
                    UpdateAnswer.Downloaded
                }
                ApkWrite.MISMATCH -> UpdateAnswer.Failed("download")
            }
        } catch (_: IOException) {
            UpdateAnswer.Failed("download")
        }
    }

    /**
     * Hands the downloaded APK, verified again, to Android's installer. Android asks the user to
     * confirm unless it lets this app update itself; InstallStatusReceiver hears how it ends.
     */
    fun install(): UpdateAnswer {
        val release = available ?: return UpdateAnswer.Failed("install")
        val apk = downloaded?.takeIf { it.isFile } ?: return UpdateAnswer.Failed("install")
        return try {
            if (apk.length() != release.size || sha256Of(apk) != release.sha256) {
                apk.delete()
                downloaded = null
                return UpdateAnswer.Failed("download")
            }
            commit(apk)
            UpdateAnswer.Installing
        } catch (_: IOException) {
            UpdateAnswer.Failed("install")
        } catch (_: SecurityException) {
            UpdateAnswer.Failed("install")
        }
    }

    private fun commit(apk: File) {
        val installer = context.packageManager.packageInstaller
        val parameters =
            PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(context.packageName)
                setSize(apk.length())
                setInstallReason(PackageManager.INSTALL_REASON_USER)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                }
            }
        val sessionId = installer.createSession(parameters)
        try {
            installer.openSession(sessionId).use { session ->
                session.openWrite("stargazing.apk", 0, apk.length()).use { output ->
                    apk.inputStream().use { it.copyTo(output) }
                    session.fsync(output)
                }
                val status =
                    Intent(context, InstallStatusReceiver::class.java)
                        .setAction(INSTALL_STATUS_ACTION)
                        .setPackage(context.packageName)
                // Mutable: the installer adds its status to the intent.
                val pending =
                    PendingIntent.getBroadcast(
                        context,
                        sessionId,
                        status,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
                    )
                session.commit(pending.intentSender)
            }
        } catch (error: IOException) {
            installer.abandonSession(sessionId)
            throw error
        }
    }
}
