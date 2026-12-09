/*
 * The backup folder as the plugin uses it (AGENTS.md, Backups): list, write atomically, read and
 * delete files by name. Three kinds of storage implement it: a folder picked through the Storage
 * Access Framework (TreeBackupFolder.kt), and `Documents/stargazing.tv/` through MediaStore
 * (MediaStoreBackupFolder.kt) or as plain files (FileBackupFolder.kt). CheckedBackupFolder.kt sits
 * in front of each and lets only backup names through. Failures are values, never exceptions.
 */
package tv.stargazing.app.backups

import java.io.IOException
import java.io.InputStream

/** Why an operation on the backup folder failed, with the app's name for it. */
enum class FolderError(val kind: String) {
    NO_FOLDER("noFolder"),
    FOLDER_MISSING("folderMissing"),
    PERMISSION_DENIED("permissionDenied"),
    FULL("full"),
    NOT_FOUND("notFound"),
    TOO_LARGE("tooLarge"),
    FAILED("failed"),
}

/** An operation's result: its value, or why it failed. */
sealed interface FolderResult<out Value> {
    data class Done<Value>(val value: Value) : FolderResult<Value>

    data class Failed(val error: FolderError) : FolderResult<Nothing>
}

/** A backup folder. */
interface BackupFolder {
    /** The names of the files in the folder (not its subfolders), in no order. */
    fun list(): FolderResult<List<String>>

    /** Writes [bytes] as the file [name], atomically as the storage allows. */
    fun write(name: String, bytes: ByteArray): FolderResult<Unit>

    /** The bytes of the file [name], refused past [MAXIMUM_BACKUP_BYTES]. */
    fun read(name: String): FolderResult<ByteArray>

    /** Deletes the file [name]. */
    fun delete(name: String): FolderResult<Unit>
}

/**
 * The bytes of [stream], or `null` when it holds more than [MAXIMUM_BACKUP_BYTES]: one byte more
 * than allowed is read, and no more.
 */
fun readAtMost(stream: InputStream): ByteArray? {
    val buffer = ByteArray(MAXIMUM_BACKUP_BYTES + 1)
    var length = 0
    while (length < buffer.size) {
        val read = stream.read(buffer, length, buffer.size - length)
        if (read < 0) break
        length += read
    }
    return if (length > MAXIMUM_BACKUP_BYTES) null else buffer.copyOf(length)
}

/** The error an [IOException] of the storage stands for. */
fun storageError(exception: IOException): FolderError {
    val message = exception.message.orEmpty()
    return when {
        "ENOSPC" in message || "No space left" in message || "EDQUOT" in message -> FolderError.FULL
        "EACCES" in message || "EPERM" in message || "EROFS" in message -> FolderError.PERMISSION_DENIED
        else -> FolderError.FAILED
    }
}
