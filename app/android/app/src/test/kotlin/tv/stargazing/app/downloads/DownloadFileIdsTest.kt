/*
 * Unit tests of the ids of partial downloads (DownloadFileIds.kt): MediaStore row ids, partial
 * file names, and that no id resolves to anything but a file directly inside the downloads folder.
 */
package tv.stargazing.app.downloads

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class DownloadFileIdsTest {
    @get:Rule val temporary = TemporaryFolder()

    @Test
    fun readsMediaStoreRowIds() {
        assertEquals(12L, mediaStoreRowId("12"))
        assertEquals(1L, mediaStoreRowId("1"))
        assertEquals(Long.MAX_VALUE, mediaStoreRowId(Long.MAX_VALUE.toString()))
    }

    @Test
    fun refusesAnythingElseAsARowId() {
        val ids =
            listOf("", "0", "-1", "1.5", "abc", "12/../3", "012", "+12", " 12", "12 ", "1e3", "0x1A", "9223372036854775808", "12.mp4.partial")
        for (id in ids) assertNull(id, mediaStoreRowId(id))
    }

    @Test
    fun parsesPartialFileNames() {
        assertEquals(PartialFileName("Inception (2010)", VideoFormat.FRAGMENTED_MP4), parsePartialFileName("Inception (2010).mp4.partial"))
        assertEquals(PartialFileName("Show - S01E02", VideoFormat.MPEG_TS), parsePartialFileName("Show - S01E02.ts.partial"))
        assertEquals(PartialFileName("Up (2)", VideoFormat.MPEG_TS), parsePartialFileName("Up (2).ts.partial"))
        assertEquals(PartialFileName("Mr. Robot", VideoFormat.MPEG_TS), parsePartialFileName("Mr. Robot.ts.partial"))
        assertEquals(partialFileName("Up (2)", VideoFormat.MPEG_TS), "Up (2).ts.partial")
    }

    @Test
    fun refusesNamesThatAreNotPartialDownloads() {
        val names =
            listOf(
                "",
                ".partial",
                ".mp4.partial",
                "../x.mp4.partial",
                "..\\x.mp4.partial",
                "a/b.mp4.partial",
                "/sdcard/Download/a.mp4.partial",
                "/a.mp4.partial",
                "..mp4.partial",
                "x.mkv.partial",
                "x.MP4.partial",
                "x.partial",
                "x.mp4",
                "x.mp4.partial.partial",
                "x.mp4.PARTIAL",
                "CON.mp4.partial",
                ".hidden.mp4.partial",
                "x\u0000.mp4.partial",
                " x.mp4.partial",
                "${"a".repeat(121)}.mp4.partial",
            )
        for (name in names) assertNull(name, parsePartialFileName(name))
    }

    @Test
    fun resolvesOnlyDirectChildrenOfTheFolder() {
        val folder = temporary.newFolder("stargazing.tv")
        val names =
            listOf(
                "Inception (2010).mp4.partial",
                "Inception (2010) (3).ts.partial",
                "../x.mp4.partial",
                "a/b.mp4.partial",
                "${folder.path}/x.mp4.partial",
                "/etc/passwd",
                "..",
                ".",
                "",
                "x.mp4",
                "x.ts.partial/../../y.ts.partial",
                "%2e%2e%2fx.mp4.partial",
            )
        val accepted = names.mapNotNull { name -> resolvePartialFile(folder, name)?.let { name to it } }
        assertEquals(listOf("Inception (2010).mp4.partial", "Inception (2010) (3).ts.partial", "%2e%2e%2fx.mp4.partial"), accepted.map { it.first })
        for ((name, file) in accepted) {
            assertEquals(name, folder.canonicalFile, file.canonicalFile.parentFile)
            assertEquals(name, name, file.name)
        }
    }

    @Test
    fun refusesLinks() {
        val folder = temporary.newFolder("stargazing.tv")
        val outside = temporary.newFile("outside.mp4")
        val inside = File(folder, "Movie.mp4").apply { createNewFile() }
        Files.createSymbolicLink(File(folder, "Escape.mp4.partial").toPath(), outside.toPath())
        Files.createSymbolicLink(File(folder, "Sibling.mp4.partial").toPath(), inside.toPath())
        assertNull(resolvePartialFile(folder, "Escape.mp4.partial"))
        assertNull(resolvePartialFile(folder, "Sibling.mp4.partial"))
    }
}
