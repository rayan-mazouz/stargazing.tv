/*
 * The chunks of a download as the app sends them: Capacitor's plugin calls carry JSON, so each
 * chunk crosses as base64 text (about 1 MiB of bytes per call, see
 * `app/src/lib/platform/android-download-files.ts`), with the offset it starts at. Writing one
 * cuts the file at that offset first, so a download resumed after a failed write never keeps
 * bytes the app doesn't count.
 */
package tv.stargazing.app.downloads

import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.util.Base64

/** The most bytes one chunk may decode to: twice what the app sends, a bound on what a call holds. */
const val MAXIMUM_CHUNK_BYTES = 2 * 1024 * 1024

/** The largest offset: JavaScript's largest safe integer, the most the app can send exactly. */
const val MAXIMUM_OFFSET = 9_007_199_254_740_991L

/**
 * The bytes of [data], standard base64 with padding (RFC 4648), or `null` when it isn't that or
 * decodes to more than [MAXIMUM_CHUNK_BYTES]. The size is checked before decoding.
 */
fun decodeChunk(data: String): ByteArray? {
    if (data.length % 4 != 0) return null
    val padding = if (data.endsWith("==")) 2 else if (data.endsWith("=")) 1 else 0
    if (data.length / 4L * 3 - padding > MAXIMUM_CHUNK_BYTES) return null
    // Every character checked first, `=` only as the padding, so the decoder never throws.
    for (index in 0 until data.length - padding) if (!isBase64Character(data[index])) return null
    return Base64.getDecoder().decode(data)
}

/** Whether [character] is in base64's standard alphabet. */
private fun isBase64Character(character: Char): Boolean =
    character in 'A'..'Z' || character in 'a'..'z' || character in '0'..'9' || character == '+' || character == '/'

/**
 * [value] (a number from the call's JSON, which Android's parser gives as an `Int` or a `Long`
 * when it is a whole number) as an offset: a non-negative safe integer, or `null`.
 */
fun downloadOffset(value: Any?): Long? {
    val offset =
        when (value) {
            is Int -> value.toLong()
            is Long -> value
            else -> return null
        }
    return offset.takeIf { it in 0..MAXIMUM_OFFSET }
}

/**
 * Writes [bytes] at [offset] of [channel] (open for writing), after cutting it there: a file
 * shorter than [offset] is left as it is and fails with [DownloadFileError.SHORTER].
 */
fun writeChunk(channel: FileChannel, offset: Long, bytes: ByteArray) {
    val size = channel.size()
    if (size < offset) throw DownloadFileException(DownloadFileError.SHORTER)
    if (size > offset) channel.truncate(offset)
    val buffer = ByteBuffer.wrap(bytes)
    while (buffer.hasRemaining()) channel.write(buffer, offset + buffer.position())
}
