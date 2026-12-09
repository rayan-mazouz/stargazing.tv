/*
 * Why a download's file couldn't be written, as the app reads it (`DOWNLOAD_FILE_ERRORS` in
 * `packages/bridge/src/downloads.ts`): the plugin rejects with exactly one of these codes, and
 * never with what the failure said, which may name the file.
 */
package tv.stargazing.app.downloads

import java.io.FileNotFoundException
import java.nio.file.AccessDeniedException
import java.nio.file.NoSuchFileException

/** Why a download's file couldn't be written, with the code the app reads. */
enum class DownloadFileError(val code: String, val message: String) {
    /** The folder, or the file being written, is gone (or isn't ours). */
    MISSING("missing", "The download's file is gone."),

    /** The file being written is shorter than where the download resumes. */
    SHORTER("shorter", "The download's file is shorter than where it resumes."),

    /** No space left. */
    FULL("full", "There is no space left to save the download."),

    /** No permission to write there. */
    DENIED("denied", "The app may not save downloads."),

    /** Anything else, invalid arguments included. */
    FAILED("failed", "The download could not be saved."),
}

/** A failure the writers raise on purpose, with its [error]. */
class DownloadFileException(val error: DownloadFileError) : Exception(error.message)

/** The errors of the system that mean no space is left. */
private val FULL_ERRORS = listOf("ENOSPC", "EDQUOT", "EFBIG")

/** The errors of the system that mean no permission. */
private val DENIED_ERRORS = listOf("EACCES", "EPERM", "EROFS")

/**
 * The error [failure] comes to. Android reports a system call's failure as an `IOException`
 * (often a `FileNotFoundException`, whatever the reason) whose message, or whose cause's, names
 * the error (`ENOSPC (No space left on device)`), so the messages are read before the types.
 */
fun downloadFileErrorOf(failure: Throwable): DownloadFileError {
    if (failure is DownloadFileException) return failure.error
    val messages = generateSequence(failure) { it.cause }.take(8).mapNotNull { it.message }.toList()
    fun says(errors: List<String>) = messages.any { message -> errors.any { message.contains(it) } }
    return when {
        says(FULL_ERRORS) || messages.any { it.contains("No space left", ignoreCase = true) } -> DownloadFileError.FULL
        failure is SecurityException || failure is AccessDeniedException || says(DENIED_ERRORS) -> DownloadFileError.DENIED
        failure is FileNotFoundException || failure is NoSuchFileException || says(listOf("ENOENT")) -> DownloadFileError.MISSING
        else -> DownloadFileError.FAILED
    }
}
