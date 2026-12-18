/*
 * Our own Capacitor plugin, `Shell`: what the app asks of the Android shell
 * (`app/src/lib/platform/android-plugin.ts`). Clearing what the trailer player left, when its
 * dialog opens and closes; writing downloads into `Download/stargazing.tv/`, which the app's
 * download engine makes, and telling whether a finished one is still there
 * (downloads/DownloadWriter.kt); the system's bars hidden while the player covers the app's whole
 * window (systembars/SystemBars.kt), and the screen held sideways there (screenorientation/): a
 * phone's fullscreen, the WebView having none; the backup folder (backups/):
 * describing it, letting the user pick it, asking for the access it needs, and listing, writing,
 * reading and deleting backups in it, by name only; and the app's updates (updates/AppUpdater.kt),
 * one step at a time on a background thread, with the update download's progress, a
 * confirmation waiting for the user and failed installations sent as events (`updateProgress`,
 * `updateConfirmationWaiting`, `updateInstallFailed`). An update step that fails unexpectedly (a
 * storage error, an installer refusing the session) resolves as failed, never crashes the app.
 * Android's confirmation of an installation is shown from the activity, as soon as it is in front
 * (InstallStatusReceiver.kt). And the activity's picture-in-picture window
 * (pictureinpicture/PictureInPictureWindow.kt): the app describes how its video plays, enters and
 * leaves the window, and hears of it as events: the activity entering or leaving it
 * (`pictureInPictureChanged`), stopping while in it (`pictureInPictureStopped`: the window closed,
 * or the screen went off, and the video pauses), and the window's buttons
 * (`pictureInPictureControl`). And the stream proxy's one POST (streams/StreamPost.kt), which the
 * WebView's own requests can't carry: their body never reaches shouldInterceptRequest. Every
 * method is harmless whatever page calls it: each checks every
 * argument, the downloads folder holds only the files the plugin made there, the backup folder
 * only backups, the permissions are asked of the user, and an update only ever comes from the
 * download origin, verified, and Android checks its signature. Capacitor runs the methods on its
 * plugins' thread, never the main one, so file work never holds up the interface. A download's
 * failure rejects with one code the app reads (DownloadFileError.kt), never with what the system
 * said; every backup method resolves with `{ ok: true, value }` or
 * `{ ok: false, error: { kind } }`, which the app validates, and none rejects.
 */
package tv.stargazing.app

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import androidx.activity.result.ActivityResult
import androidx.lifecycle.Lifecycle
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.util.Base64
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import org.json.JSONException
import org.json.JSONObject
import tv.stargazing.app.backups.BackupFolder
import tv.stargazing.app.backups.BackupFolders
import tv.stargazing.app.backups.FolderDescription
import tv.stargazing.app.backups.FolderError
import tv.stargazing.app.backups.FolderResult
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
import tv.stargazing.app.json.parseJson
import tv.stargazing.app.pictureinpicture.PictureInPictureWindow
import tv.stargazing.app.pictureinpicture.readWindowPlayback
import tv.stargazing.app.screenorientation.requestedOrientation
import tv.stargazing.app.streams.BAD_GATEWAY
import tv.stargazing.app.streams.ProxyResponse
import tv.stargazing.app.streams.StreamPostRequest
import tv.stargazing.app.streams.StreamProxy
import tv.stargazing.app.streams.emptyResponse
import tv.stargazing.app.streams.parseStreamPostRequest
import tv.stargazing.app.systembars.SystemBars
import tv.stargazing.app.trailers.clearTrailerData as clearTrailerPlayerData
import tv.stargazing.app.updates.AppUpdater
import tv.stargazing.app.updates.InstallConfirmations
import tv.stargazing.app.updates.InstallFailures
import tv.stargazing.app.updates.UpdateAnswer

/** The alias of the storage permission, which only Android 9 and earlier ask for. */
private const val STORAGE = "storage"

/** The folder downloads go to, inside the shared Downloads folder. */
private const val DOWNLOADS_FOLDER_NAME = "stargazing.tv"

/**
 * The stream proxy's POSTs sent at once: a lookup asks one per title, and a host that stalls
 * holds its thread until the proxy's timeouts end it.
 */
private const val STREAM_POST_THREADS = 2

/** The states of the shared storage in which a download's file can be looked for. */
private val READABLE_STORAGE_STATES = setOf(Environment.MEDIA_MOUNTED, Environment.MEDIA_MOUNTED_READ_ONLY)

/** The page's view of an update step's outcome (`app/src/lib/platform/android-updates.ts`). */
private fun UpdateAnswer.toJson(): JSObject =
    when (this) {
        UpdateAnswer.UpToDate -> JSObject().put("kind", "upToDate")
        is UpdateAnswer.Available -> JSObject().put("kind", "available").put("release", release)
        UpdateAnswer.Downloaded -> JSObject().put("kind", "downloaded")
        UpdateAnswer.Installing -> JSObject().put("kind", "installing")
        is UpdateAnswer.Failed -> JSObject().put("kind", "failed").put("error", error)
    }

/** The app's plugin. */
@CapacitorPlugin(
    name = "Shell",
    permissions = [Permission(alias = STORAGE, strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE])],
)
class ShellPlugin : Plugin() {
    private val downloads: DownloadWriter by lazy { downloadWriter() }
    private val folders by lazy { BackupFolders(context) }

    /**
     * Calls waiting for the storage permission (`openDownload`, `requestBackupFolderAccess`); one
     * request answers them all.
     */
    private val callsAwaitingStorage = mutableListOf<PluginCall>()

    private lateinit var updater: AppUpdater

    /** Runs the update steps one at a time, off the main thread. */
    private val updateSteps: ExecutorService = Executors.newSingleThreadExecutor()

    private lateinit var pictureInPicture: PictureInPictureWindow

    /** The system's bars, hidden while the player covers the app's whole window. */
    private val systemBars = SystemBars()

    /**
     * Sends the stream proxy's one POST, off Capacitor's plugins' thread, which a slow host would
     * otherwise hold up for every other method.
     */
    private val streamPosts: ExecutorService = Executors.newFixedThreadPool(STREAM_POST_THREADS)

    private val streamProxy = StreamProxy()

    override fun load() {
        pictureInPicture =
            PictureInPictureWindow(
                activity,
                webView = { bridge.webView },
                changed = { active -> notifyListeners("pictureInPictureChanged", JSObject().put("active", active)) },
                controlPressed = { control ->
                    notifyListeners("pictureInPictureControl", JSObject().put("control", control.id))
                },
            )
        updater = AppUpdater(context.applicationContext)
        InstallFailures.listener = { notifyListeners("updateInstallFailed", JSObject()) }
        InstallConfirmations.listener = {
            notifyListeners("updateConfirmationWaiting", JSObject())
            bridge.executeOnMainThread { showWaitingConfirmation() }
        }
        // A confirmation that arrived before the plugin loaded.
        bridge.executeOnMainThread { showWaitingConfirmation() }
    }

    override fun handleOnResume() {
        showWaitingConfirmation()
    }

    override fun handleOnStop() {
        if (pictureInPicture.active) notifyListeners("pictureInPictureStopped", JSObject())
    }

    override fun handleOnDestroy() {
        pictureInPicture.release()
        InstallFailures.listener = null
        InstallConfirmations.listener = null
        updateSteps.shutdown()
        streamPosts.shutdown()
    }

    /** Shows Android's waiting confirmation of an installation, if the activity is in front. */
    private fun showWaitingConfirmation() {
        if (!activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
        val confirmation = InstallConfirmations.take() ?: return
        try {
            activity.startActivity(confirmation)
        } catch (_: ActivityNotFoundException) {
            InstallFailures.report()
        }
    }

    /**
     * Runs [step] on the update thread and resolves [call] with its outcome; an unexpected failure
     * of the step resolves as [failure].
     */
    private fun runUpdateStep(
        call: PluginCall,
        failure: String,
        step: () -> UpdateAnswer,
    ) {
        updateSteps.execute {
            val answer =
                try {
                    step()
                } catch (_: IOException) {
                    UpdateAnswer.Failed(failure)
                } catch (_: RuntimeException) {
                    UpdateAnswer.Failed(failure)
                }
            call.resolve(answer.toJson())
        }
    }

    /** Reads the Android feed: is a newer release out? */
    @PluginMethod
    fun checkForUpdate(call: PluginCall) {
        runUpdateStep(call, "network") { updater.check() }
    }

    /** Downloads and verifies the release the last check found. */
    @PluginMethod
    fun downloadUpdate(call: PluginCall) {
        runUpdateStep(call, "download") {
            updater.download { fraction -> notifyListeners("updateProgress", JSObject().put("fraction", fraction)) }
        }
    }

    /** Hands the downloaded release to Android's installer. */
    @PluginMethod
    fun installUpdate(call: PluginCall) {
        runUpdateStep(call, "install") { updater.install() }
    }

    /**
     * `{ url, headerSet, body }`: the stream proxy's one POST (streams/StreamPost.kt), refused
     * with `400` without contacting anything when it breaks the rules. Answers
     * `{ status, contentType?, body }`, the body in base64; never rejects.
     */
    @PluginMethod
    fun postStream(call: PluginCall) {
        val request = parseStreamPostRequest(stringArgument(call, "url"), stringArgument(call, "headerSet"), stringArgument(call, "body"))
        streamPosts.execute {
            val response =
                try {
                    when (request) {
                        is StreamPostRequest.Accepted -> streamProxy.post(request)
                        is StreamPostRequest.Refused -> emptyResponse(request.status)
                    }
                } catch (_: RuntimeException) {
                    // Capacitor would never answer the call; the page reads a failed host.
                    emptyResponse(BAD_GATEWAY)
                }
            call.resolve(postAnswer(response))
        }
    }

    /** Whether this device has picture-in-picture: `{ supported }`. */
    @PluginMethod
    fun describePictureInPicture(call: PluginCall) {
        call.resolve(JSObject().put("supported", pictureInPicture.supported))
    }

    /**
     * Hides the navigation bar while the player covers the app's whole window (`on`), and shows
     * it otherwise; hidden, it comes back with a swipe from the screen's edge. The status bar is
     * the activity's to hide, always.
     */
    @PluginMethod
    fun setImmersive(call: PluginCall) {
        val on = call.getBoolean("on") ?: false
        bridge.executeOnMainThread {
            if (on) systemBars.hide(activity) else systemBars.show(activity)
            call.resolve()
        }
    }

    /**
     * `{ orientation }`: holds the screen sideways for the player (`landscape`), a phone's
     * fullscreen, or lets it follow how the phone is held (`unspecified`).
     */
    @PluginMethod
    fun setOrientation(call: PluginCall) {
        val name = call.getString("orientation") ?: return call.reject("unknown orientation")
        val orientation = requestedOrientation(name) ?: return call.reject("unknown orientation")
        bridge.executeOnMainThread {
            activity.requestedOrientation = orientation
            call.resolve()
        }
    }

    /**
     * `{ playing, width?, height?, picture?, controls? }`: how the video plays (WindowPlayback.kt),
     * which the window follows. Answers `{}`.
     */
    @PluginMethod
    fun setPictureInPicture(call: PluginCall) {
        val playback =
            try {
                readWindowPlayback(parseJson(call.data.toString()))
            } catch (_: JSONException) {
                null
            } ?: return call.reject("invalid playback")
        bridge.executeOnMainThread {
            pictureInPicture.update(playback)
            call.resolve()
        }
    }

    /** Enters the picture-in-picture window. Answers `{ entered }`. */
    @PluginMethod
    fun enterPictureInPicture(call: PluginCall) {
        bridge.executeOnMainThread { call.resolve(JSObject().put("entered", pictureInPicture.enter())) }
    }

    /** Closes the picture-in-picture window, if the activity is in it. Answers `{}`. */
    @PluginMethod
    fun leavePictureInPicture(call: PluginCall) {
        bridge.executeOnMainThread {
            pictureInPicture.leave()
            call.resolve()
        }
    }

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
     * `{ file, name }`: whether a published download is still in the downloads folder
     * (DownloadWriter.exists). Answers `{ exists }`. Only looks, and never asks for the storage
     * permission: without it (Android 9 and earlier), or with the shared storage unmounted, the
     * check can't tell and fails, so the app keeps the download.
     */
    @PluginMethod
    fun checkDownload(call: PluginCall) {
        val file = stringArgument(call, "file") ?: return reject(call, DownloadFileError.FAILED)
        val name = stringArgument(call, "name") ?: return reject(call, DownloadFileError.FAILED)
        if (needsStoragePermission()) return reject(call, DownloadFileError.DENIED)
        if (Environment.getExternalStorageState() !in READABLE_STORAGE_STATES) return reject(call, DownloadFileError.FAILED)
        answer(call) { JSObject().put("exists", downloads.exists(file, name)) }
    }

    /**
     * The storage permission's answer, on the main thread. Capacitor hands back the call that
     * asked; every call waiting is answered, each back on the plugins' thread: a download tried
     * again when granted, refused otherwise; a backup folder's access with the folder's
     * description, which tells whether it was granted.
     */
    @PermissionCallback
    private fun storagePermissionAnswered(call: PluginCall) {
        val waiting = synchronized(callsAwaitingStorage) { callsAwaitingStorage.toList().also { callsAwaitingStorage.clear() } }
        val granted = getPermissionState(STORAGE) == PermissionState.GRANTED
        for (each in waiting.ifEmpty { listOf(call) }) {
            bridge.execute {
                when {
                    each.methodName == "requestBackupFolderAccess" -> each.resolve(done(describe()))
                    granted -> openDownload(each)
                    else -> reject(each, DownloadFileError.DENIED)
                }
            }
        }
    }

    /**
     * Keeps [call] until the storage permission is answered, asking for it unless a request is
     * already waiting: two downloads starting together (resumed at launch), or a download and the
     * backup folder, make one request.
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

    /** What the backup folder is. */
    @PluginMethod
    fun describeBackupFolder(call: PluginCall) {
        call.resolve(done(describe()))
    }

    /** Shows the system's folder picker; resolves with the folder picked, or no value if cancelled. */
    @PluginMethod
    fun pickBackupFolder(call: PluginCall) {
        if (!folders.hasFolderPicker) return call.resolve(failed(FolderError.FAILED))
        val intent =
            Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION,
            )
        startActivityForResult(call, intent, "backupFolderPicked")
    }

    @ActivityCallback
    private fun backupFolderPicked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val tree = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || tree == null) return call.resolve(JSObject().put("ok", true))
        try {
            folders.keep(tree)
        } catch (_: SecurityException) {
            return call.resolve(failed(FolderError.PERMISSION_DENIED))
        }
        call.resolve(done(describe()))
    }

    /**
     * Asks for the access `Documents/stargazing.tv/` lacks: the storage permission on Android 9 and
     * earlier, otherwise "All files access" (the app explained why first). Resolves with the
     * folder's description once the user is back.
     */
    @PluginMethod
    fun requestBackupFolderAccess(call: PluginCall) {
        if (folders.hasFolderPicker) return call.resolve(done(describe()))
        if (folders.needsStoragePermission) return awaitStoragePermission(call)
        val settings = folders.allFilesAccessIntent ?: return call.resolve(done(describe()))
        startActivityForResult(call, settings, "allFilesAccessAnswered")
    }

    @ActivityCallback
    private fun allFilesAccessAnswered(call: PluginCall?, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        // The settings screen answers nothing: the access is read again.
        call?.resolve(done(describe()))
    }

    /** The names of the backups and partial files in the folder, the newest first. */
    @PluginMethod
    fun listBackups(call: PluginCall) {
        call.resolve(
            withFolder { folder ->
                when (val listed = folder.list()) {
                    is FolderResult.Failed -> failed(listed.error)
                    is FolderResult.Done -> done(JSArray(listed.value))
                }
            },
        )
    }

    /** Writes the backup `name` with the text `text`, atomically. */
    @PluginMethod
    fun writeBackup(call: PluginCall) {
        val name = call.getString("name")
        val text = call.getString("text")
        if (name == null || text == null) return call.resolve(failed(FolderError.FAILED))
        call.resolve(withFolder { folder -> outcome(folder.write(name, text.toByteArray(Charsets.UTF_8))) })
    }

    /** The text of the backup `name`. */
    @PluginMethod
    fun readBackup(call: PluginCall) {
        val name = call.getString("name") ?: return call.resolve(failed(FolderError.FAILED))
        call.resolve(
            withFolder { folder ->
                when (val read = folder.read(name)) {
                    is FolderResult.Failed -> failed(read.error)
                    is FolderResult.Done -> decode(read.value)?.let(::done) ?: failed(FolderError.FAILED)
                }
            },
        )
    }

    /** Deletes the backup or partial file `name`. */
    @PluginMethod
    fun deleteBackup(call: PluginCall) {
        val name = call.getString("name") ?: return call.resolve(failed(FolderError.FAILED))
        call.resolve(withFolder { folder -> outcome(folder.delete(name)) })
    }

    private fun withFolder(operation: (BackupFolder) -> JSObject): JSObject =
        when (val folder = folders.current()) {
            is FolderResult.Failed -> failed(folder.error)
            is FolderResult.Done -> operation(folder.value)
        }

    private fun describe(): JSObject =
        when (val description = folders.describe()) {
            FolderDescription.None -> JSObject().put("kind", "none")
            is FolderDescription.Picked ->
                JSObject().put("kind", "picked").put("name", description.name).apply {
                    description.problem?.let { put("problem", it.kind) }
                }
            is FolderDescription.Documents ->
                JSObject()
                    .put("kind", "documents")
                    .put("writeAccess", description.writeAccess.kind)
                    .put("earlierInstalls", description.earlierInstalls.kind)
        }

    private companion object {
        fun done(value: Any): JSObject = JSObject().put("ok", true).put("value", value)

        fun failed(error: FolderError): JSObject = JSObject().put("ok", false).put("error", JSObject().put("kind", error.kind))

        /** The page's view of the stream proxy's answer to its POST, whose body is already whole. */
        fun postAnswer(response: ProxyResponse): JSObject {
            val body = response.body.use { it.readBytes() }
            val contentType = response.mimeType?.let { type -> response.charset?.let { "$type; charset=$it" } ?: type }
            return JSObject()
                .put("status", response.status)
                .put("body", Base64.getEncoder().encodeToString(body))
                .apply { contentType?.let { put("contentType", it) } }
        }

        fun outcome(result: FolderResult<Unit>): JSObject =
            when (result) {
                is FolderResult.Failed -> failed(result.error)
                is FolderResult.Done -> JSObject().put("ok", true)
            }

        /** [bytes] as UTF-8 text, `null` when they aren't: such a file is no backup. */
        fun decode(bytes: ByteArray): String? =
            try {
                Charsets.UTF_8
                    .newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes))
                    .toString()
            } catch (_: CharacterCodingException) {
                null
            }
    }
}
