/*
 * Writes a downloaded APK to the app's cache, verified: never more bytes than the feed's size,
 * then exactly that size and the feed's SHA-256, or nothing. It is written to a partial file and
 * renamed once verified, so a file under the final name is always a verified APK. Plain JVM code,
 * unit-tested.
 */
package tv.stargazing.app.updates

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest

/** How writing an APK ended. */
enum class ApkWrite {
    /** Written and verified, under its final name. */
    VERIFIED,

    /** The bytes weren't the release's (too many, too few, another checksum): nothing kept. */
    MISMATCH,
}

/** The SHA-256 of [file], lower-case hex. */
fun sha256Of(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
        val buffer = ByteArray(64 * 1024)
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            digest.update(buffer, 0, count)
        }
    }
    return hex(digest.digest())
}

private fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }

/**
 * Copies [input] to [target] (through `[target].partial`) if it is exactly the APK [release]
 * describes, reporting the share written (0 to 1) to [onProgress] at most once per percent.
 *
 * @throws IOException When reading or writing fails; nothing is left under [target]'s name.
 */
fun writeVerifiedApk(
    input: InputStream,
    release: AndroidRelease,
    target: File,
    onProgress: (Double) -> Unit,
): ApkWrite {
    val partial = File(target.parentFile, "${target.name}.partial")
    target.delete()
    var written = 0L
    var reported = -1L
    val digest = MessageDigest.getInstance("SHA-256")
    try {
        partial.outputStream().use { output ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                written += count
                if (written > release.size) return ApkWrite.MISMATCH
                digest.update(buffer, 0, count)
                output.write(buffer, 0, count)
                val percent = written * 100 / release.size
                if (percent != reported) {
                    reported = percent
                    onProgress(written.toDouble() / release.size)
                }
            }
            output.fd.sync()
        }
        val sha256 = hex(digest.digest())
        if (written != release.size || sha256 != release.sha256) return ApkWrite.MISMATCH
        if (!partial.renameTo(target)) throw IOException("could not rename ${partial.name}")
        return ApkWrite.VERIFIED
    } finally {
        partial.delete()
    }
}
