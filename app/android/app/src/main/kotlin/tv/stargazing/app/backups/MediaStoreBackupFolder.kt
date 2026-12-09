/*
 * `Documents/stargazing.tv/` through MediaStore, on Android 10 and later without "All files
 * access" (AGENTS.md, Backups): writing there needs no permission. A backup is written as a
 * pending item (IS_PENDING 1, then 0), so no one sees it before it is whole; Android deletes a
 * pending item left behind by itself. The app sees only the files this install wrote, so a
 * reinstalled app doesn't find the earlier ones (the settings say so). Every query names the
 * folder's relative path, so nothing outside it is ever listed, read or deleted.
 */
package tv.stargazing.app.backups

import android.content.ContentResolver
import android.content.ContentUris
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.annotation.RequiresApi
import java.io.FileOutputStream
import java.io.IOException

/** The backup folder's path in shared storage, as MediaStore writes relative paths. */
const val DOCUMENTS_FOLDER_PATH = "Documents/stargazing.tv/"

/** `Documents/stargazing.tv/` through MediaStore. */
@RequiresApi(Build.VERSION_CODES.Q)
class MediaStoreBackupFolder(private val resolver: ContentResolver) : BackupFolder {
    private val collection: Uri = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)

    override fun list(): FolderResult<List<String>> =
        guarded {
            val names = mutableListOf<String>()
            query(arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null) { cursor -> names += cursor.getString(0) }
            FolderResult.Done(names)
        }

    override fun write(name: String, bytes: ByteArray): FolderResult<Unit> =
        guarded {
            // An earlier file of the same name would make MediaStore give this one another name.
            for (existing in find(name)) resolver.delete(existing, null, null)
            val values =
                ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                    put(MediaStore.MediaColumns.MIME_TYPE, "application/json")
                    put(MediaStore.MediaColumns.RELATIVE_PATH, DOCUMENTS_FOLDER_PATH)
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
            val item = resolver.insert(collection, values) ?: return@guarded FolderResult.Failed(FolderError.FAILED)
            val written =
                try {
                    writeItem(item, bytes)
                    resolver.update(item, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
                    displayNameOf(item) == name
                } catch (exception: IOException) {
                    resolver.delete(item, null, null)
                    throw exception
                }
            if (written) {
                FolderResult.Done(Unit)
            } else {
                resolver.delete(item, null, null)
                FolderResult.Failed(FolderError.FAILED)
            }
        }

    override fun read(name: String): FolderResult<ByteArray> =
        guarded {
            val item = find(name).firstOrNull() ?: return@guarded FolderResult.Failed(FolderError.NOT_FOUND)
            val stream = resolver.openInputStream(item) ?: return@guarded FolderResult.Failed(FolderError.NOT_FOUND)
            val bytes = stream.use(::readAtMost) ?: return@guarded FolderResult.Failed(FolderError.TOO_LARGE)
            FolderResult.Done(bytes)
        }

    override fun delete(name: String): FolderResult<Unit> =
        guarded {
            val items = find(name)
            if (items.isEmpty()) return@guarded FolderResult.Failed(FolderError.NOT_FOUND)
            for (item in items) resolver.delete(item, null, null)
            FolderResult.Done(Unit)
        }

    private fun writeItem(item: Uri, bytes: ByteArray) {
        val descriptor = resolver.openFileDescriptor(item, "w") ?: throw IOException("no file for $item")
        descriptor.use {
            FileOutputStream(it.fileDescriptor).use { stream ->
                stream.write(bytes)
                stream.fd.sync()
            }
        }
    }

    /** The items of the folder named [name] (normally one). */
    private fun find(name: String): List<Uri> {
        val items = mutableListOf<Uri>()
        query(arrayOf(MediaStore.MediaColumns._ID), name) { cursor ->
            items += ContentUris.withAppendedId(collection, cursor.getLong(0))
        }
        return items
    }

    private fun displayNameOf(item: Uri): String? =
        resolver.query(item, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        }

    /** Runs [each] on every row of the folder (named [name], if given), with [columns]. */
    private fun query(columns: Array<String>, name: String?, each: (Cursor) -> Unit) {
        val selection =
            buildString {
                append("${MediaStore.MediaColumns.RELATIVE_PATH} = ?")
                if (name != null) append(" AND ${MediaStore.MediaColumns.DISPLAY_NAME} = ?")
            }
        val arguments = listOfNotNull(DOCUMENTS_FOLDER_PATH, name).toTypedArray()
        resolver.query(collection, columns, selection, arguments, null)?.use { cursor ->
            while (cursor.moveToNext()) each(cursor)
        }
    }

    /** [operation]'s result, its storage failures turned into errors. */
    private fun <Value> guarded(operation: () -> FolderResult<Value>): FolderResult<Value> =
        try {
            operation()
        } catch (exception: IOException) {
            FolderResult.Failed(storageError(exception))
        } catch (_: SecurityException) {
            FolderResult.Failed(FolderError.PERMISSION_DENIED)
        } catch (_: IllegalStateException) {
            // MediaStore refuses an insert it can't place (shared storage unmounted).
            FolderResult.Failed(FolderError.FOLDER_MISSING)
        }
}
