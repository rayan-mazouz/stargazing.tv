/*
 * The ids the shell gives the app for a partial download, and their checks: every id comes back
 * from the page, so it is parsed again and must name one of our files in the downloads folder,
 * and nothing else. On Android 10 and later an id is a MediaStore row id; on Android 9 and
 * earlier it is the partial file's name, `<stem>.<extension>.partial`, which must resolve to a
 * file directly inside the folder, never through a link. A finished download on Android 9 and
 * earlier is found again by its published name, `<stem>.<extension>`, checked the same way.
 */
package tv.stargazing.app.downloads

import java.io.File
import java.io.IOException
import java.nio.file.Files

/** The suffix of a partial download's file on Android 9 and earlier. */
private const val PARTIAL_SUFFIX = ".partial"

/** A partial download's file name, parsed: the stem it will be published under, and its format. */
data class PartialFileName(val stem: String, val format: VideoFormat)

/** The MediaStore row id [id] stands for (a positive decimal, written plainly), or `null`. */
fun mediaStoreRowId(id: String): Long? = id.toLongOrNull()?.takeIf { it > 0 && it.toString() == id }

/** The partial file name of a download of [format] to be named [stem]. */
fun partialFileName(stem: String, format: VideoFormat): String = "$stem.${format.extension}$PARTIAL_SUFFIX"

/**
 * [name] parsed as a partial download's file name (`<stem>.<mp4|ts>.partial`, the stem a base
 * name, possibly numbered), or `null`. A name that parses is a single file name: no separator, no
 * `..`, nothing hidden.
 */
fun parsePartialFileName(name: String): PartialFileName? {
    if (!name.endsWith(PARTIAL_SUFFIX)) return null
    val withoutSuffix = name.removeSuffix(PARTIAL_SUFFIX)
    val format = VideoFormat.ofExtension(withoutSuffix.substringAfterLast('.', "")) ?: return null
    val stem = withoutSuffix.removeSuffix(".${format.extension}")
    return if (isDownloadStem(stem)) PartialFileName(stem, format) else null
}

/**
 * Whether [name] is a published download's file name, as [FolderDownloadWriter] names one:
 * `<stem>.<mp4|ts>`, the stem a base name, possibly numbered.
 */
fun isDownloadFileName(name: String): Boolean {
    val format = VideoFormat.ofExtension(name.substringAfterLast('.', "")) ?: return false
    return isDownloadStem(name.removeSuffix(".${format.extension}"))
}

/**
 * The partial download [name] names in [folder], or `null` when it isn't a partial file name,
 * or would resolve anywhere but directly inside [folder], or is a link.
 */
fun resolvePartialFile(folder: File, name: String): File? = if (parsePartialFileName(name) == null) null else resolveInFolder(folder, name)

/**
 * The published download [name] names in [folder], or `null` when it isn't a published
 * download's file name, or would resolve anywhere but directly inside [folder], or is a link.
 */
fun resolveDownloadFile(folder: File, name: String): File? = if (!isDownloadFileName(name)) null else resolveInFolder(folder, name)

/** The file [name] in [folder], or `null` when it would be anywhere else, or is a link. */
private fun resolveInFolder(folder: File, name: String): File? {
    return try {
        val canonicalFolder = folder.canonicalFile
        val file = File(canonicalFolder, name)
        file.takeIf { !Files.isSymbolicLink(it.toPath()) && it.canonicalFile.parentFile == canonicalFolder }
    } catch (error: IOException) {
        null
    }
}
