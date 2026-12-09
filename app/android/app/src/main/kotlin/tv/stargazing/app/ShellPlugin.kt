/*
 * Our own Capacitor plugin, `Shell`: what the app asks of the Android shell
 * (`app/src/lib/platform/android-plugin.ts`). Clearing what the trailer player left, when its
 * dialog opens and closes; and writing downloads into `Download/stargazing.tv/`, which the app's
 * download engine makes (downloads/DownloadWriter.kt). Every method is harmless whatever page
 * calls it: each checks every argument, writes only inside that folder, and touches only the
 * files it made there. Capacitor runs the methods on its plugins' thread, never the main one, so
 * file work never holds up the interface. Failures reject with one code the app reads
 * (DownloadFileError.kt), never with what the system said.
 */
package tv.stargazing.app

import android.Manifest
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.io.File
import org.json.JSONObject
import tv.stargazing.app.downloads.DownloadFileError
import tv.stargazing.app.downloads.DownloadWriter
import tv.stargazing.app.downloads.FolderDownloadWriter
import tv.stargazing.app.downloads.MediaStoreDownloadWriter
import tv.stargazing.app.downloads.VideoFormat
import tv.stargazing.app.downloads.decodeChunk
import tv.stargazing.app.downloads.downloadFileErrorOf
import tv.stargazing.app.downloads.downloadOffset
import tv.stargazing.app.downloads.downloadSubtitles
import tv.stargazing.app.downloads.isDownloadBaseName
import tv.stargazing.app.trailers.clearTrailerData as clearTrailerPlayerData

/** The alias of the storage permission, which only Android 9 and earlier ask for. */
private const val STORAGE = "storage"

/** The folder downloads go to, inside the shared Downloads folder. */
private const val DOWNLOADS_FOLDER_NAME = "stargazing.tv"

/** The app's plugin. */
@CapacitorPlugin(
    name = "Shell",
    permissions = [Permission(alias = STORAGE, strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE])],
)
class ShellPlugin : Plugin() {
    private val downloads: DownloadWriter by lazy { downloadWriter() }

    /** `openDownload` calls waiting for the storage permission; one request answers them all. */
    private val callsAwaitingStorage = mutableListOf<PluginCall>()

    /** Clears the trailer player's cookies and storage (TrailerData.kt). */
    @PluginMethod
    fun clearTrailerData(call: PluginCall) {
        bridge.executeOnMainThread { clearTrailerPlayerData { call.resolve() } }
    }

    /**
     * `{ name, extension, file? }`: gets a partial download ready (DownloadWriter.open), asking
     * for the storage permission first on Android 9 and earlier. Answers `{ file }`.
     */
    @PluginMethod
    fun openDownload(call: PluginCall) {
        val name = stringArgument(call, "name")?.takeIf(::isDownloadBaseName) ?: return reject(call, DownloadFileError.FAILED)
        val format = stringArgument(call, "extension")?.let(VideoFormat::ofExtension) ?: return reject(call, DownloadFileError.FAILED)
        val previous = if (call.data.has("file")) stringArgument(call, "file") ?: return reject(call, DownloadFileError.FAILED) else null
        if (needsStoragePermission()) return awaitStoragePermission(call)
        answer(call) { JSObject().put("file", downloads.open(name, format, previous)) }
    }

    /** `{ file, offset, data }`: writes a base64 chunk at `offset` (DownloadWriter.write). Answers `{}`. */
    @PluginMethod
    fun writeDownload(call: PluginCall) {
        val file = stringArgument(call, "file") ?: return reject(call, DownloadFileError.FAILED)
        val offset = downloadOffset(call.data.opt("offset")) ?: return reject(call, DownloadFileError.FAILED)
        val bytes = stringArgument(call, "data")?.let(::decodeChunk) ?: return reject(call, DownloadFileError.FAILED)
        answer(call) {
            downloads.write(file, offset, bytes)
            JSObject()
        }
    }

    /** `{ file, subtitles? }`: publishes a whole download (DownloadWriter.finish). Answers `{ name }`. */
    @PluginMethod
    fun finishDownload(call: PluginCall) {
        val file = stringArgument(call, "file") ?: return reject(call, DownloadFileError.FAILED)
        val subtitles =
            if (call.data.has("subtitles")) {
                val given = call.data.opt("subtitles") as? JSONObject ?: return reject(call, DownloadFileError.FAILED)
                downloadSubtitles(given.opt("language"), given.opt("text")) ?: return reject(call, DownloadFileError.FAILED)
            } else {
                null
            }
        answer(call) { JSObject().put("name", downloads.finish(file, subtitles)) }
    }

    /** `{ file }`: deletes a partial download (DownloadWriter.discard). Answers `{}`. */
    @PluginMethod
    fun discardDownload(call: PluginCall) {
        val file = stringArgument(call, "file") ?: return reject(call, DownloadFileError.FAILED)
        answer(call) {
            downloads.discard(file)
            JSObject()
        }
    }

    /**
     * The storage permission's answer, on the main thread. Capacitor hands back the call that
     * asked; every call waiting is answered, each back on the plugins' thread: tried again when
     * granted, refused otherwise.
     */
    @PermissionCallback
    private fun storagePermissionAnswered(call: PluginCall) {
        val waiting = synchronized(callsAwaitingStorage) { callsAwaitingStorage.toList().also { callsAwaitingStorage.clear() } }
        val granted = getPermissionState(STORAGE) == PermissionState.GRANTED
        for (each in waiting.ifEmpty { listOf(call) }) {
            bridge.execute { if (granted) openDownload(each) else reject(each, DownloadFileError.DENIED) }
        }
    }

    /**
     * Keeps [call] until the storage permission is answered, asking for it unless a request is
     * already waiting: two downloads starting together (resumed at launch) make one request.
     */
    private fun awaitStoragePermission(call: PluginCall) {
        val first = synchronized(callsAwaitingStorage) { callsAwaitingStorage.add(call) && callsAwaitingStorage.size == 1 }
        if (first) requestPermissionForAlias(STORAGE, call, "storagePermissionAnswered")
    }

    /** Whether writing downloads needs the storage permission, not granted yet: Android 9 and earlier. */
    private fun needsStoragePermission(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && getPermissionState(STORAGE) != PermissionState.GRANTED

    /** MediaStore's pending items on Android 10 and later, files on Android 9 and earlier. */
    private fun downloadWriter(): DownloadWriter {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return MediaStoreDownloadWriter(context.contentResolver)
        val folder = File(sharedDownloadsFolder(), DOWNLOADS_FOLDER_NAME)
        return FolderDownloadWriter(folder) { file, mimeType ->
            MediaScannerConnection.scanFile(context, arrayOf(file.path), arrayOf(mimeType), null)
        }
    }

    // The shared Downloads folder's path, which Android 9 and earlier write to directly, with the
    // storage permission; deprecated from Android 10, which uses MediaStore instead.
    @Suppress("DEPRECATION")
    private fun sharedDownloadsFolder(): File = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)

    /** Resolves [call] with what [work] answers, or rejects it with the error its failure comes to. */
    private fun answer(call: PluginCall, work: () -> JSObject) {
        val result =
            try {
                work()
            } catch (failure: Exception) {
                // Capacitor rethrows what a method throws, which would end the app.
                return reject(call, downloadFileErrorOf(failure))
            }
        call.resolve(result)
    }

    private fun reject(call: PluginCall, error: DownloadFileError) {
        call.reject(error.message, error.code)
    }

    /** The argument [key] of [call] when it is a string; `null` when it is missing or not one. */
    private fun stringArgument(call: PluginCall, key: String): String? = call.data.opt(key) as? String
}
