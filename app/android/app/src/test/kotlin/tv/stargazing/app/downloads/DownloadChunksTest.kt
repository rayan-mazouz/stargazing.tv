/*
 * Unit tests of the download chunks (DownloadChunks.kt): base64 decoding and its size bound,
 * offsets, writing at an offset, and the errors failures come to (DownloadFileError.kt).
 */
package tv.stargazing.app.downloads

import java.io.FileNotFoundException
import java.io.IOException
import java.nio.channels.FileChannel
import java.nio.file.AccessDeniedException
import java.nio.file.NoSuchFileException
import java.nio.file.Path
import java.nio.file.StandardOpenOption
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class DownloadChunksTest {
    @get:Rule val temporary = TemporaryFolder()

    @Test
    fun decodesPaddedBase64() {
        assertArrayEquals(ByteArray(0), decodeChunk(""))
        assertArrayEquals("f".toByteArray(), decodeChunk("Zg=="))
        assertArrayEquals("fo".toByteArray(), decodeChunk("Zm8="))
        assertArrayEquals("foo".toByteArray(), decodeChunk("Zm9v"))
        assertArrayEquals(byteArrayOf(-5, -1, -2), decodeChunk("+//+"))
    }

    @Test
    fun refusesAnythingElse() {
        val texts = listOf("Zg", "Zm8", "Zg=", "Z===", "Zg==Zg==", "Zm9v\n", "Zm 9", "Zm9-", "Zm9_", "=Zm9", "Zm=v", "é123")
        for (text in texts) assertNull(text, decodeChunk(text))
    }

    @Test
    fun boundsTheDecodedSize() {
        // 699,050 groups of four characters are 2,097,150 bytes; "AAA=" adds 2, to exactly 2 MiB.
        assertEquals(2_097_152, decodeChunk("A".repeat(699_050 * 4) + "AAA=")?.size)
        assertNull(decodeChunk("A".repeat(699_051 * 4)))
    }

    @Test
    fun readsOffsets() {
        assertEquals(0L, downloadOffset(0))
        assertEquals(1_048_576L, downloadOffset(1_048_576))
        assertEquals(5_000_000_000L, downloadOffset(5_000_000_000L))
        assertEquals(9_007_199_254_740_991L, downloadOffset(9_007_199_254_740_991L))
        for (value in listOf(-1, -1L, 9_007_199_254_740_992L, 1.5, 1.0, "12", null, true)) assertNull("$value", downloadOffset(value))
    }

    @Test
    fun appendsAtTheEnd() {
        val file = temporary.newFile()
        write(file.toPath(), 0, "abc")
        write(file.toPath(), 3, "def")
        assertEquals("abcdef", file.readText())
    }

    @Test
    fun cutsTheFileAtTheOffsetFirst() {
        val file = temporary.newFile().apply { writeText("abcdef") }
        write(file.toPath(), 2, "X")
        assertEquals("abX", file.readText())
        write(file.toPath(), 0, "")
        assertEquals("", file.readText())
    }

    @Test
    fun refusesAnOffsetPastTheEnd() {
        val file = temporary.newFile().apply { writeText("abc") }
        val failure = runCatching { write(file.toPath(), 4, "d") }.exceptionOrNull()
        assertEquals(DownloadFileError.SHORTER, (failure as? DownloadFileException)?.error)
        assertEquals("abc", file.readText())
    }

    @Test
    fun mapsFailuresToTheirErrors() {
        val cases =
            listOf(
                DownloadFileException(DownloadFileError.SHORTER) to DownloadFileError.SHORTER,
                IOException("write failed: ENOSPC (No space left on device)") to DownloadFileError.FULL,
                IOException("No space left on device") to DownloadFileError.FULL,
                IOException("outer", IOException("write failed: EDQUOT (Quota exceeded)")) to DownloadFileError.FULL,
                FileNotFoundException("/storage/emulated/0/Download/x: open failed: EACCES (Permission denied)") to DownloadFileError.DENIED,
                SecurityException("not allowed") to DownloadFileError.DENIED,
                AccessDeniedException("/x") to DownloadFileError.DENIED,
                IOException("open failed: EROFS (Read-only file system)") to DownloadFileError.DENIED,
                FileNotFoundException("No item at content://media/external/downloads/12") to DownloadFileError.MISSING,
                NoSuchFileException("/x") to DownloadFileError.MISSING,
                IOException("open failed: ENOENT (No such file or directory)") to DownloadFileError.MISSING,
                IOException("broken pipe") to DownloadFileError.FAILED,
                IllegalStateException() to DownloadFileError.FAILED,
            )
        for ((failure, error) in cases) assertEquals("$failure", error, downloadFileErrorOf(failure))
    }

    private fun write(path: Path, offset: Long, text: String) {
        FileChannel.open(path, StandardOpenOption.WRITE).use { writeChunk(it, offset, text.toByteArray()) }
    }
}
