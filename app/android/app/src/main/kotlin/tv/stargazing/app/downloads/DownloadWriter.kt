/*
 * What the Android shell does for a download (AGENTS.md, Downloads): the app's download engine
 * makes the file, and the shell only writes it into `Download/stargazing.tv/`, under an id it
 * gives the app. Two writers do it: MediaStore's pending items on Android 10 and later
 * (MediaStoreDownloadWriter.kt), a `.partial` file on Android 9 and earlier
 * (FolderDownloadWriter.kt). Every id the app hands back is checked to be one of ours in that
 * folder before anything is touched. Each can also tell whether a published download is still
 * there (the user may delete it in another app), by looking only.
 */
package tv.stargazing.app.downloads

/** The longest subtitle text saved beside a download, in UTF-16 code units, as in `downloads.ts`. */
const val MAXIMUM_SUBTITLE_TEXT_LENGTH = 8 * 1024 * 1024

/** Subtitles saved beside a download: their language (in the file's name) and SRT text. */
data class DownloadSubtitles(val language: String, val text: String)

/** [language] and [text] (from the call's JSON) as subtitles, or `null` when either is invalid. */
fun downloadSubtitles(language: Any?, text: Any?): DownloadSubtitles? {
    if (language !is String || !isSubtitleLanguage(language)) return null
    if (text !is String || text.length > MAXIMUM_SUBTITLE_TEXT_LENGTH) return null
    return DownloadSubtitles(language, text)
}

/**
 * Writes downloads into the downloads folder. Each method fails with a [DownloadFileException],
 * or with what the system threw (see [downloadFileErrorOf]); an id that isn't one of ours fails
 * with [DownloadFileError.MISSING].
 */
interface DownloadWriter {
    /**
     * Gets a partial download of [format] ready, named after [name] (a valid base name), and
     * answers its id: [previous] when it is one of ours of that format (a download resuming),
     * otherwise a new empty one, after deleting [previous] if it is one of ours.
     */
    fun open(name: String, format: VideoFormat, previous: String?): String

    /** Cuts the partial download [file] at [offset], then writes [bytes] there (see [writeChunk]). */
    fun write(file: String, offset: Long, bytes: ByteArray)

    /**
     * Publishes the whole download [file] under its final name, never over another file, with
     * [subtitles] beside it (their failure leaves the video without them, nothing more), and
     * answers that name.
     */
    fun finish(file: String, subtitles: DownloadSubtitles?): String

    /** Deletes the partial download [file]; one already gone is fine. */
    fun discard(file: String)

    /**
     * Whether the published download [file] (the id [open] gave), which [finish] named [name], is
     * still in the downloads folder. Only looks: nothing is written or deleted. Fails when that
     * can't be told, and for an id or a name that isn't one of ours.
     */
    fun exists(file: String, name: String): Boolean
}
