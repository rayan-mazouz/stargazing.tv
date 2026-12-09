/*
 * Which backup folder this device uses, and what it is (AGENTS.md, Backups):
 *
 * - With a system folder picker (an activity resolves ACTION_OPEN_DOCUMENT_TREE; never a device
 *   check), the folder the user picked, whose URI and persisted permission the shell keeps. A
 *   folder that disappeared or lost its permission is reported, never replaced.
 * - Without one (many TVs), the fixed `Documents/stargazing.tv/` folder: plain files on Android 9
 *   and earlier (with the storage permission) and on Android 11 and later once "All files access"
 *   is granted, through MediaStore otherwise. "All files access" is only ever used for that
 *   folder, through FileBackupFolder.
 *
 * Every folder is wrapped in CheckedBackupFolder, so only backup names reach it.
 */
package tv.stargazing.app.backups

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.core.content.edit
import androidx.core.net.toUri
import java.io.File

/** What the backup folder is, as the app's settings show it. */
sealed interface FolderDescription {
    data object None : FolderDescription

    /** A picked folder: its name, and what keeps it from being used, if anything. */
    data class Picked(val name: String, val problem: FolderError?) : FolderDescription

    /** `Documents/stargazing.tv/`, on a device without a folder picker. */
    data class Documents(val writeAccess: WriteAccess, val earlierInstalls: EarlierInstalls) : FolderDescription
}

/** Whether the app may write `Documents/stargazing.tv/`. */
enum class WriteAccess(val kind: String) {
    GRANTED("granted"),
    NEEDS_PERMISSION("needsPermission"),
}

/** Whether the app sees the backups an earlier install of it left in `Documents/stargazing.tv/`. */
enum class EarlierInstalls(val kind: String) {
    VISIBLE("visible"),
    ASKABLE("askable"),
    HIDDEN("hidden"),
}

/** The backup folder of this device. */
class BackupFolders(private val context: Context) {
    private val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

    /** Whether the system has a folder picker. */
    val hasFolderPicker: Boolean
        get() =
            activitiesFor(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)).any {
                it.activityInfo.packageName != FRAMEWORK_STUBS_PACKAGE
            }

    /** The intent of the system's "All files access" screen for this app, where there is one. */
    val allFilesAccessIntent: Intent?
        get() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null
            // The app's own switch, or, on devices without it, the list of apps holding the access.
            return listOf(
                Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, "package:${context.packageName}".toUri()),
                Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION),
            ).firstOrNull { it.resolveActivity(context.packageManager) != null }
        }

    /** Whether Android 9 or earlier still needs the storage permission to write the folder. */
    val needsStoragePermission: Boolean
        get() =
            !hasFolderPicker &&
                Build.VERSION.SDK_INT <= Build.VERSION_CODES.P &&
                context.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED

    /** The folder, or why there is none to use. */
    fun current(): FolderResult<BackupFolder> {
        if (hasFolderPicker) {
            val tree = pickedTree() ?: return FolderResult.Failed(FolderError.NO_FOLDER)
            if (!hasPermission(tree)) return FolderResult.Failed(FolderError.PERMISSION_DENIED)
            return FolderResult.Done(CheckedBackupFolder(TreeBackupFolder(ContentDocumentTree(context.contentResolver, tree))))
        }
        if (needsStoragePermission) return FolderResult.Failed(FolderError.PERMISSION_DENIED)
        val folder =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && !hasAllFilesAccess()) {
                MediaStoreBackupFolder(context.contentResolver)
            } else {
                FileBackupFolder(documentsFolder())
            }
        return FolderResult.Done(CheckedBackupFolder(folder))
    }

    /** What the folder is. */
    fun describe(): FolderDescription {
        if (!hasFolderPicker) {
            val writeAccess = if (needsStoragePermission) WriteAccess.NEEDS_PERMISSION else WriteAccess.GRANTED
            return FolderDescription.Documents(writeAccess, earlierInstalls())
        }
        val tree = pickedTree() ?: return FolderDescription.None
        val name = folderName(tree)
        return when {
            !hasPermission(tree) -> FolderDescription.Picked(name ?: tree.lastPathSegment.orEmpty(), FolderError.PERMISSION_DENIED)
            name == null -> FolderDescription.Picked(tree.lastPathSegment.orEmpty(), FolderError.FOLDER_MISSING)
            else -> FolderDescription.Picked(name, null)
        }
    }

    /**
     * Keeps [tree], just picked, as the backup folder: its permission persisted, and the earlier
     * folder's released.
     */
    fun keep(tree: Uri) {
        val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        context.contentResolver.takePersistableUriPermission(tree, flags)
        val earlier = pickedTree()
        if (earlier != null && earlier != tree) {
            runCatching { context.contentResolver.releasePersistableUriPermission(earlier, flags) }
        }
        preferences.edit { putString(TREE_KEY, tree.toString()) }
    }

    private fun activitiesFor(intent: Intent): List<ResolveInfo> =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.packageManager.queryIntentActivities(
                intent,
                PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY.toLong()),
            )
        } else {
            @Suppress("DEPRECATION") // The only form before Android 13.
            context.packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
        }

    private fun pickedTree(): Uri? = preferences.getString(TREE_KEY, null)?.toUri()

    private fun hasPermission(tree: Uri): Boolean =
        context.contentResolver.persistedUriPermissions.any {
            it.uri == tree && it.isReadPermission && it.isWritePermission
        }

    /** The picked folder's name, `null` when it is gone. */
    private fun folderName(tree: Uri): String? =
        try {
            val tree = ContentDocumentTree(context.contentResolver, tree)
            if (tree.isAvailable()) tree.name() else null
        } catch (_: RuntimeException) {
            null
        }

    private fun earlierInstalls(): EarlierInstalls =
        when {
            Build.VERSION.SDK_INT <= Build.VERSION_CODES.P -> EarlierInstalls.VISIBLE
            hasAllFilesAccess() -> EarlierInstalls.VISIBLE
            allFilesAccessIntent != null -> EarlierInstalls.ASKABLE
            else -> EarlierInstalls.HIDDEN
        }

    private fun hasAllFilesAccess(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Environment.isExternalStorageManager()

    private companion object {
        const val PREFERENCES = "backup-folder"
        const val TREE_KEY = "tree"

        /** Android TV's stubs of the activities a TV doesn't have. */
        const val FRAMEWORK_STUBS_PACKAGE = "com.android.tv.frameworkpackagestubs"
    }
}

/** `Documents/stargazing.tv/` in shared storage. */
// Deprecated for apps that reach shared storage only through MediaStore; plain files are used
// here only where Android lets the app read them (see above).
@Suppress("DEPRECATION")
fun documentsFolder(): File = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS), "stargazing.tv")
