/*
 * `Documents/stargazing.tv/` as plain files: on Android 9 and earlier (with the storage
 * permission), and on Android 11 and later once "All files access" is granted, which lets a
 * reinstalled app see the backups an earlier install made (AGENTS.md, Backups). The folder is
 * created when the first backup is written. A backup is written to its partial file (created
 * anew, never through an existing link, and flushed to the disk), then renamed. Only regular files
 * directly in the folder are read or deleted: a link named like a backup, pointing anywhere, is
 * left alone.
 */
package tv.stargazing.app.backups

import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.NoSuchFileException
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption

/** The backup folder [directory], kept as plain files. */
class FileBackupFolder(private val directory: File) : BackupFolder {
    override fun list(): FolderResult<List<String>> {
        if (!directory.exists()) return FolderResult.Done(emptyList())
        if (!directory.isDirectory) return FolderResult.Failed(FolderError.FOLDER_MISSING)
        val entries = directory.listFiles() ?: return FolderResult.Failed(FolderError.PERMISSION_DENIED)
        return FolderResult.Done(entries.filter { isRegularFile(it.toPath()) }.map { it.name })
    }

    override fun write(name: String, bytes: ByteArray): FolderResult<Unit> {
        if (!directory.isDirectory && !directory.mkdirs()) return FolderResult.Failed(FolderError.PERMISSION_DENIED)
        val partial = pathOf(partialNameOf(name))
        return try {
            // A leftover partial file, or a link in its place, goes first: the new file is
            // created exclusively, so nothing is written through a link.
            Files.deleteIfExists(partial)
            FileChannel.open(partial, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE).use { channel ->
                val buffer = ByteBuffer.wrap(bytes)
                while (buffer.hasRemaining()) channel.write(buffer)
                channel.force(true)
            }
            Files.move(partial, pathOf(name), StandardCopyOption.ATOMIC_MOVE)
            FolderResult.Done(Unit)
        } catch (exception: IOException) {
            runCatching { Files.deleteIfExists(partial) }
            FolderResult.Failed(storageError(exception))
        } catch (_: SecurityException) {
            FolderResult.Failed(FolderError.PERMISSION_DENIED)
        }
    }

    override fun read(name: String): FolderResult<ByteArray> {
        val path = pathOf(name)
        return try {
            if (!isRegularFile(path)) return FolderResult.Failed(missing())
            if (Files.size(path) > MAXIMUM_BACKUP_BYTES) return FolderResult.Failed(FolderError.TOO_LARGE)
            val bytes =
                Files.newInputStream(path, LinkOption.NOFOLLOW_LINKS).use(::readAtMost)
                    ?: return FolderResult.Failed(FolderError.TOO_LARGE)
            FolderResult.Done(bytes)
        } catch (_: NoSuchFileException) {
            FolderResult.Failed(missing())
        } catch (exception: IOException) {
            FolderResult.Failed(storageError(exception))
        } catch (_: SecurityException) {
            FolderResult.Failed(FolderError.PERMISSION_DENIED)
        }
    }

    override fun delete(name: String): FolderResult<Unit> {
        val path = pathOf(name)
        return try {
            if (!isRegularFile(path)) return FolderResult.Failed(missing())
            Files.delete(path)
            FolderResult.Done(Unit)
        } catch (_: NoSuchFileException) {
            FolderResult.Failed(missing())
        } catch (exception: IOException) {
            FolderResult.Failed(storageError(exception))
        } catch (_: SecurityException) {
            FolderResult.Failed(FolderError.PERMISSION_DENIED)
        }
    }

    /** The file [name] directly in the folder; [CheckedBackupFolder] lets no separator through. */
    private fun pathOf(name: String): Path {
        check('/' !in name && '\\' !in name && name != "." && name != "..") { "not a file name" }
        return directory.toPath().resolve(name)
    }

    private fun missing(): FolderError = if (directory.isDirectory) FolderError.NOT_FOUND else FolderError.FOLDER_MISSING

    private fun isRegularFile(path: Path): Boolean = Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)
}
