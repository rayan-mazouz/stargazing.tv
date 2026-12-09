/*
 * The download writer of Android 10 and later: MediaStore's Downloads collection, in
 * `Download/stargazing.tv/`, without any permission. A download is a pending item (`IS_PENDING`
 * 1), which other apps don't see and whose file isn't under its final name, until it is whole;
 * MediaStore numbers its name if it is taken. Its id is the row id. An id the app hands back
 * counts only when its row is visible to us (an app sees its own items, pending ones included),
 * still pending, and in that folder; anything else is missing, and never touched.
 */
package tv.stargazing.app.downloads

import android.content.ContentResolver
import android.content.ContentUris
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import androidx.annotation.RequiresApi

/** The folder of downloads, as MediaStore's `RELATIVE_PATH` writes it. */
private val DOWNLOADS_FOLDER = "${Environment.DIRECTORY_DOWNLOADS}/stargazing.tv/"

private val ITEM_COLUMNS =
    arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.RELATIVE_PATH, MediaStore.MediaColumns.IS_PENDING)

/** A pending item of ours in the downloads folder, and its current name. */
private data class PendingItem(val uri: Uri, val displayName: String)

/** Writes downloads as MediaStore items through [resolver]. */
@RequiresApi(Build.VERSION_CODES.Q)
class MediaStoreDownloadWriter(private val resolver: ContentResolver) : DownloadWriter {
    private val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI

    override fun open(name: String, format: VideoFormat, previous: String?): String {
        val item = previous?.let(::pendingItem)
        if (item != null) {
            if (extensionOf(item.displayName) == format.extension) {
                // Marked pending again: MediaStore deletes a pending item about a week after it was
                // last marked, and a paused download may wait longer than that.
                setPending(item.uri, true)
                return previous
            }
            resolver.delete(item.uri, null, null)
        }
        val uri = insertPending("$name.${format.extension}", format.mimeType)
        return ContentUris.parseId(uri).toString()
    }

    override fun write(file: String, offset: Long, bytes: ByteArray) {
        val item = pendingItem(file) ?: throw DownloadFileException(DownloadFileError.MISSING)
        // "rw" keeps what is written; the chunk cuts the file at its offset itself.
        val descriptor = resolver.openFileDescriptor(item.uri, "rw") ?: throw DownloadFileException(DownloadFileError.MISSING)
        ParcelFileDescriptor.AutoCloseOutputStream(descriptor).use { writeChunk(it.channel, offset, bytes) }
    }

    override fun finish(file: String, subtitles: DownloadSubtitles?): String {
        val item = pendingItem(file) ?: throw DownloadFileException(DownloadFileError.MISSING)
        val extension = extensionOf(item.displayName)
        val stem = if (extension.isEmpty()) item.displayName else item.displayName.dropLast(extension.length + 1)
        if (subtitles != null) saveSubtitles(subtitlesName(stem, subtitles.language), subtitles.text)
        if (!setPending(item.uri, false)) throw DownloadFileException(DownloadFileError.MISSING)
        // Publishing may number the name again, if a file took it meanwhile.
        return query(item.uri)?.use { cursor -> if (cursor.moveToFirst()) cursor.getString(0) else null } ?: item.displayName
    }

    override fun discard(file: String) {
        if (mediaStoreRowId(file) == null) throw DownloadFileException(DownloadFileError.MISSING)
        val item = pendingItem(file) ?: return
        resolver.delete(item.uri, null, null)
    }

    /** Inserts a pending item named [displayName] of [mimeType] in the downloads folder. */
    private fun insertPending(displayName: String, mimeType: String): Uri {
        val values =
            ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, displayName)
                put(MediaStore.MediaColumns.RELATIVE_PATH, DOWNLOADS_FOLDER)
                put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
        return resolver.insert(collection, values) ?: throw DownloadFileException(DownloadFileError.FAILED)
    }

    /** Marks [uri] pending, or ends that so other apps see it. Whether the item was there. */
    private fun setPending(uri: Uri, pending: Boolean): Boolean {
        val values = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, if (pending) 1 else 0) }
        return resolver.update(uri, values, null, null) > 0
    }

    /**
     * Writes [text] as UTF-8 to a new item named [name] beside the video, published once whole.
     * A failure only leaves the video without subtitles, so it is dropped with what it wrote.
     */
    private fun saveSubtitles(name: String, text: String) {
        val item = runCatching { insertPending(name, SUBTITLES_MIME_TYPE) }.getOrNull() ?: return
        try {
            val stream = resolver.openOutputStream(item, "w") ?: throw DownloadFileException(DownloadFileError.FAILED)
            stream.use { it.write(text.toByteArray(Charsets.UTF_8)) }
            if (!setPending(item, false)) throw DownloadFileException(DownloadFileError.MISSING)
        } catch (error: Exception) {
            runCatching { resolver.delete(item, null, null) }
        }
    }

    /** The pending item of ours [id] names, or `null`. */
    private fun pendingItem(id: String): PendingItem? {
        val rowId = mediaStoreRowId(id) ?: return null
        val uri = ContentUris.withAppendedId(collection, rowId)
        return query(uri)?.use { cursor ->
            if (!cursor.moveToFirst()) return null
            val displayName = cursor.getString(0) ?: return null
            val ours = cursor.getString(1) == DOWNLOADS_FOLDER && cursor.getInt(2) == 1
            if (ours) PendingItem(uri, displayName) else null
        }
    }

    /** [ITEM_COLUMNS] of the item [uri], pending or not. */
    private fun query(uri: Uri): Cursor? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val arguments = Bundle().apply { putInt(MediaStore.QUERY_ARG_MATCH_PENDING, MediaStore.MATCH_INCLUDE) }
            resolver.query(uri, ITEM_COLUMNS, arguments, null)
        } else {
            queryIncludingPendingOnQ(uri)
        }

    // Android 10's only way to see pending items; Android 11 replaced it with QUERY_ARG_MATCH_PENDING.
    @Suppress("DEPRECATION")
    private fun queryIncludingPendingOnQ(uri: Uri): Cursor? = resolver.query(MediaStore.setIncludePending(uri), ITEM_COLUMNS, null, null, null)

    private companion object {
        /** The extension of [name], lower case, or "" without one. */
        fun extensionOf(name: String): String = name.substringAfterLast('.', "").lowercase()
    }
}
