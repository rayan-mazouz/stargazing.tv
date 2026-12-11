/*
 * Unit tests of the download writer of Android 9 and earlier (FolderDownloadWriter.kt), on a
 * temporary folder: partial files, resuming, publishing under a free name with the subtitles
 * beside, discarding, telling whether a published download is still there, and that ids and
 * names naming anything else are missing and touch nothing.
 */
package tv.stargazing.app.downloads

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class FolderDownloadWriterTest {
    @get:Rule val temporary = TemporaryFolder()

    private lateinit var folder: File
    private lateinit var writer: FolderDownloadWriter
    private val published = mutableListOf<Pair<String, String>>()

    @Before
    fun createWriter() {
        folder = File(temporary.root, "Download/stargazing.tv")
        writer = FolderDownloadWriter(folder) { file, mimeType -> published += file.name to mimeType }
    }

    @Test
    fun writesAndPublishesADownload() {
        val file = writer.open("Inception (2010)", VideoFormat.FRAGMENTED_MP4, null)
        assertEquals("Inception (2010).mp4.partial", file)
        writer.write(file, 0, "abc".toByteArray())
        writer.write(file, 3, "def".toByteArray())
        assertEquals("Inception (2010).mp4", writer.finish(file, null))
        assertEquals(setOf("Inception (2010).mp4"), names())
        assertEquals("abcdef", File(folder, "Inception (2010).mp4").readText())
        assertEquals(listOf("Inception (2010).mp4" to "video/mp4"), published)
    }

    @Test
    fun resumesThePartialFileOfTheSameFormat() {
        val file = writer.open("Show - S01E02", VideoFormat.MPEG_TS, null)
        writer.write(file, 0, "abc".toByteArray())
        assertEquals(file, writer.open("Show - S01E02", VideoFormat.MPEG_TS, file))
        writer.write(file, 2, "Z".toByteArray())
        assertEquals("abZ", File(folder, file).readText())
    }

    @Test
    fun startsOverInTheOtherFormat() {
        val file = writer.open("Show - S01E02", VideoFormat.MPEG_TS, null)
        val other = writer.open("Show - S01E02", VideoFormat.FRAGMENTED_MP4, file)
        assertEquals("Show - S01E02.mp4.partial", other)
        assertEquals(setOf(other), names())
    }

    @Test
    fun neverSharesAPartialFile() {
        val first = writer.open("Dune (2021)", VideoFormat.FRAGMENTED_MP4, null)
        val second = writer.open("Dune (2021)", VideoFormat.FRAGMENTED_MP4, null)
        assertEquals("Dune (2021) (2).mp4.partial", second)
        writer.write(first, 0, "first".toByteArray())
        writer.write(second, 0, "second".toByteArray())
        assertEquals("Dune (2021).mp4", writer.finish(first, null))
        assertEquals("Dune (2021) (2).mp4", writer.finish(second, null))
        assertEquals("second", File(folder, "Dune (2021) (2).mp4").readText())
    }

    @Test
    fun opensANewFileWhenThePreviousIsGoneOrNotOurs() {
        folder.mkdirs()
        val outside = temporary.newFile("outside.mp4.partial").apply { writeText("keep") }
        for (previous in listOf("Gone.mp4.partial", "../outside.mp4.partial", outside.path, "12")) {
            val file = writer.open("Up (2009)", VideoFormat.FRAGMENTED_MP4, previous)
            assertEquals(previous, "Up (2009).mp4.partial", file)
            writer.discard(file)
        }
        assertEquals("keep", outside.readText())
    }

    @Test
    fun neverReplacesAFile() {
        folder.mkdirs()
        File(folder, "Up (2009).mp4").writeText("mine")
        File(folder, "Up (2009) (2).en.srt").writeText("mine too")
        val file = writer.open("Up (2009)", VideoFormat.FRAGMENTED_MP4, null)
        writer.write(file, 0, "video".toByteArray())
        assertEquals("Up (2009) (3).mp4", writer.finish(file, DownloadSubtitles("en", "1\n00:00:01,000 --> 00:00:02,000\nÉté\n")))
        assertEquals(setOf("Up (2009).mp4", "Up (2009) (2).en.srt", "Up (2009) (3).mp4", "Up (2009) (3).en.srt"), names())
        assertEquals("mine", File(folder, "Up (2009).mp4").readText())
        assertEquals("mine too", File(folder, "Up (2009) (2).en.srt").readText())
        assertEquals("1\n00:00:01,000 --> 00:00:02,000\nÉté\n", File(folder, "Up (2009) (3).en.srt").readText(Charsets.UTF_8))
        assertEquals(listOf("Up (2009) (3).en.srt" to "application/x-subrip", "Up (2009) (3).mp4" to "video/mp4"), published)
    }

    @Test
    fun replacesALeftoverPartialSubtitlesFile() {
        folder.mkdirs()
        File(folder, "Up.fr.srt.partial").writeText("leftover")
        val file = writer.open("Up", VideoFormat.MPEG_TS, null)
        assertEquals("Up.ts", writer.finish(file, DownloadSubtitles("fr", "text")))
        assertEquals(setOf("Up.ts", "Up.fr.srt"), names())
        assertEquals("text", File(folder, "Up.fr.srt").readText())
    }

    @Test
    fun publishesTheVideoWhenItsSubtitlesFail() {
        folder.mkdirs()
        // A folder under the subtitles' partial name: they can't be written.
        File(folder, "Up.fr.srt.partial/inside").mkdirs()
        val file = writer.open("Up", VideoFormat.MPEG_TS, null)
        assertEquals("Up.ts", writer.finish(file, DownloadSubtitles("fr", "text")))
        assertEquals(setOf("Up.ts", "Up.fr.srt.partial"), names())
    }

    @Test
    fun discardsOnlyPartialFilesOfOurs() {
        val file = writer.open("Up", VideoFormat.MPEG_TS, null)
        writer.discard(file)
        writer.discard(file)
        assertEquals(emptySet<String>(), names())
        File(folder, "Up.ts").writeText("finished")
        assertEquals(DownloadFileError.MISSING, failureOf { writer.discard("Up.ts") })
        assertEquals(DownloadFileError.MISSING, failureOf { writer.discard("../Up.ts.partial") })
        assertTrue(File(folder, "Up.ts").exists())
    }

    @Test
    fun refusesIdsThatAreNotOurs() {
        val outside = temporary.newFile("outside.ts.partial").apply { writeText("keep") }
        writer.open("Up", VideoFormat.MPEG_TS, null)
        for (id in listOf("../outside.ts.partial", outside.path, "Up.ts", "Up", "", "12", "Missing.ts.partial")) {
            assertEquals(id, DownloadFileError.MISSING, failureOf { writer.write(id, 0, "x".toByteArray()) })
            assertEquals(id, DownloadFileError.MISSING, failureOf { writer.finish(id, null) })
        }
        assertEquals("keep", outside.readText())
        assertFalse(File(folder, "Missing.ts.partial").exists())
    }

    @Test
    fun tellsWhetherAPublishedDownloadIsStillThere() {
        val file = writer.open("Up", VideoFormat.MPEG_TS, null)
        val name = writer.finish(file, DownloadSubtitles("fr", "text"))
        assertTrue(writer.exists(file, name))
        File(folder, name).delete()
        assertFalse(writer.exists(file, name))
        // Only looked: the subtitles stay, and nothing was written.
        assertEquals(setOf("Up.fr.srt"), names())
        folder.deleteRecursively()
        assertFalse(writer.exists(file, name))
        assertFalse(folder.exists())
    }

    @Test
    fun refusesToCheckNamesThatAreNotOurs() {
        folder.mkdirs()
        val outside = temporary.newFile("outside.ts")
        File(folder, "Up.fr.srt").writeText("subtitles")
        Files.createSymbolicLink(File(folder, "Link.ts").toPath(), outside.toPath())
        for (name in listOf("../outside.ts", outside.path, "Up.fr.srt", "Up.ts.partial", "Link.ts", "", "CON.ts", ".hidden.ts")) {
            assertEquals(name, DownloadFileError.MISSING, failureOf { writer.exists("Up.ts.partial", name) })
        }
        assertTrue(outside.exists())
    }

    @Test
    fun refusesAnOffsetPastTheEnd() {
        val file = writer.open("Up", VideoFormat.MPEG_TS, null)
        assertEquals(DownloadFileError.SHORTER, failureOf { writer.write(file, 1, "x".toByteArray()) })
    }

    private fun names(): Set<String> = folder.list()?.toSet().orEmpty()

    private fun failureOf(work: () -> Unit): DownloadFileError? = runCatching(work).exceptionOrNull()?.let(::downloadFileErrorOf)
}
