/*
 * The download writer of Android 9 and earlier, where MediaStore has no pending items: plain
 * files in `Download/stargazing.tv/`, with the storage permission (ShellPlugin.kt asks for it).
 * A download is written to `<stem>.<extension>.partial`, created new (numbered when a partial file
 * of that name exists, so two downloads never share one) and named by its id; once whole, its
 * subtitles are written beside it (through their own `.partial` file) and it takes the first free
 * name, never replacing a file. A published download is found again by its name alone (the
 * partial file's is gone by then). Nothing outside the folder is reachable: ids are checked by
 * [resolvePartialFile], published names by [resolveDownloadFile], and every other name is built
 * here. No Android API, so the JVM tests run
 * it on a temporary folder.
 */
package tv.stargazing.app.downloads

import java.io.File
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.NoSuchFileException
import java.nio.file.Path
import java.nio.file.StandardOpenOption
import java.nio.file.attribute.BasicFileAttributes

/**
 * Writes downloads into [folder], which it creates when needed. [published] is told of each file
 * once it has its final name, with its type, so it shows in other apps (the media scanner).
 */
class FolderDownloadWriter(private val folder: File, private val published: (File, String) -> Unit) : DownloadWriter {
    override fun open(name: String, format: VideoFormat, previous: String?): String {
        if (previous != null) {
            val file = resolvePartialFile(folder, previous)
            if (file != null) {
                if (parsePartialFileName(previous)?.format == format && isFile(file.toPath())) return previous
                Files.deleteIfExists(file.toPath())
            }
        }
        if (!folder.isDirectory && !folder.mkdirs() && !folder.isDirectory) {
            throw DownloadFileException(DownloadFileError.MISSING)
        }
        for (number in 1..MAXIMUM_COPY_NUMBER) {
            val partial = partialFileName(copyStem(name, number), format)
            if (File(folder, partial).createNewFile()) return partial
        }
        throw DownloadFileException(DownloadFileError.FAILED)
    }

    override fun write(file: String, offset: Long, bytes: ByteArray) {
        val partial = partialFile(file)
        // Opened without creating it: a partial file that disappeared is missing, not empty.
        FileChannel.open(partial, StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS).use { writeChunk(it, offset, bytes) }
    }

    override fun finish(file: String, subtitles: DownloadSubtitles?): String {
        val partial = partialFile(file)
        val (stem, format) = parsePartialFileName(file) ?: throw DownloadFileException(DownloadFileError.MISSING)
        if (!isFile(partial)) throw DownloadFileException(DownloadFileError.MISSING)
        val finalStem =
            freeDownloadStem(stem, format, subtitles?.language) { Files.exists(folderPath().resolve(it), LinkOption.NOFOLLOW_LINKS) }
                ?: throw DownloadFileException(DownloadFileError.FAILED)
        if (subtitles != null) saveSubtitles(subtitlesName(finalStem, subtitles.language), subtitles.text)
        val video = folderPath().resolve("$finalStem.${format.extension}")
        // Without REPLACE_EXISTING, a file that took the name meanwhile is never replaced.
        Files.move(partial, video)
        // The video is published; other apps not hearing of it yet doesn't undo that.
        runCatching { published(video.toFile(), format.mimeType) }
        return video.fileName.toString()
    }

    override fun discard(file: String) {
        Files.deleteIfExists(partialFile(file))
    }

    override fun exists(file: String, name: String): Boolean {
        val video = resolveDownloadFile(folder, name) ?: throw DownloadFileException(DownloadFileError.MISSING)
        return try {
            // Read without following a link; only "no such file" says it is gone, any other
            // failure (no permission) can't tell.
            Files.readAttributes(video.toPath(), BasicFileAttributes::class.java, LinkOption.NOFOLLOW_LINKS)
            true
        } catch (error: NoSuchFileException) {
            false
        }
    }

    /** The partial download [file] names, or a [DownloadFileError.MISSING] failure. */
    private fun partialFile(file: String): Path =
        resolvePartialFile(folder, file)?.toPath() ?: throw DownloadFileException(DownloadFileError.MISSING)

    private fun folderPath(): Path = folder.canonicalFile.toPath()

    /**
     * Writes [text] as UTF-8 to [name] in the folder, whole or not at all (a `.partial` file,
     * then renamed, never over a file). A failure only leaves the video without subtitles.
     */
    private fun saveSubtitles(name: String, text: String) {
        var partial: Path? = null
        try {
            val target = folderPath().resolve(name)
            partial = folderPath().resolve("$name$PARTIAL_SUBTITLES_SUFFIX")
            // A partial file of that name is a leftover of ours.
            Files.deleteIfExists(partial)
            Files.newOutputStream(partial, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS).use {
                it.write(text.toByteArray(Charsets.UTF_8))
            }
            Files.move(partial, target)
            published(target.toFile(), SUBTITLES_MIME_TYPE)
        } catch (error: Exception) {
            partial?.let { runCatching { Files.deleteIfExists(it) } }
        }
    }

    private companion object {
        /** The suffix of subtitles being written. */
        const val PARTIAL_SUBTITLES_SUFFIX = ".partial"

        fun isFile(path: Path): Boolean = Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)
    }
}
