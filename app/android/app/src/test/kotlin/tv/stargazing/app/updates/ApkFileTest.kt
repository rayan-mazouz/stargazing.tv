/*
 * Tests of writing a downloaded APK: kept only when it is exactly the release's size and SHA-256,
 * never left half-written under its final name, with its progress reported once per percent.
 */
package tv.stargazing.app.updates

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest

class ApkFileTest {
    @get:Rule val folder = TemporaryFolder()

    private val apk = ByteArray(1000) { (it % 251).toByte() }

    private fun sha256(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    private fun release(
        size: Long = apk.size.toLong(),
        sha256: String = sha256(apk),
    ) = AndroidRelease(1_004_002, "1.4.2", "https://download.stargazing.tv/0123456789abcdef0123456789abcdef/1.4.2/stargazing-1.4.2.apk", size, sha256)

    @Test
    fun keepsTheReleaseItsFeedDescribes() {
        val target = folder.root.resolve("stargazing-1.4.2.apk")
        val progress = mutableListOf<Double>()
        assertEquals(ApkWrite.VERIFIED, writeVerifiedApk(ByteArrayInputStream(apk), release(), target) { progress.add(it) })
        assertTrue(target.readBytes().contentEquals(apk))
        assertEquals(sha256(apk), sha256Of(target))
        assertEquals(1.0, progress.last(), 0.0)
        assertEquals(listOf("stargazing-1.4.2.apk"), folder.root.list()?.toList())
    }

    @Test
    fun keepsNothingOfAnotherChecksumOrSize() {
        val target = folder.root.resolve("stargazing-1.4.2.apk")
        assertEquals(ApkWrite.MISMATCH, writeVerifiedApk(ByteArrayInputStream(apk), release(sha256 = "0".repeat(64)), target) {})
        assertEquals(ApkWrite.MISMATCH, writeVerifiedApk(ByteArrayInputStream(apk), release(size = 999), target) {})
        assertEquals(ApkWrite.MISMATCH, writeVerifiedApk(ByteArrayInputStream(apk), release(size = 1001), target) {})
        assertFalse(target.exists())
        assertEquals(emptyList<String>(), folder.root.list()?.toList())
    }

    @Test
    fun leavesNothingWhenTheDownloadBreaks() {
        val target = folder.root.resolve("stargazing-1.4.2.apk")
        val breaking =
            object : InputStream() {
                private var sent = 0

                override fun read(): Int {
                    if (sent == 500) throw IOException("connection reset")
                    return apk[sent++].toInt() and 0xff
                }
            }
        try {
            writeVerifiedApk(breaking, release(), target) {}
        } catch (_: IOException) {
            // Expected: the caller reports the failed download.
        }
        assertEquals(emptyList<String>(), folder.root.list()?.toList())
    }

    @Test
    fun reportsProgressAtMostOncePerPercent() {
        val big = ByteArray(1_000_000)
        val progress = mutableListOf<Double>()
        writeVerifiedApk(ByteArrayInputStream(big), release(big.size.toLong(), sha256(big)), folder.root.resolve("a.apk")) {
            progress.add(it)
        }
        assertTrue(progress.size <= 101)
        assertEquals(progress.sorted(), progress)
    }
}
