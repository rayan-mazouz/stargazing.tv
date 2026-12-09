/*
 * Unit tests of the download names (DownloadNames.kt): the same names accepted and refused as
 * the app's rules (`packages/bridge/src/download-names.test.ts`), and the choice of a free name.
 */
package tv.stargazing.app.downloads

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DownloadNamesTest {
    @Test
    fun acceptsTheNamesTheAppBuilds() {
        val names =
            listOf(
                "Inception (2010)",
                "Breaking Bad - S01E02 - Cat's in the Bag",
                "Amélie (2001)",
                "千と千尋の神隠し (2001)",
                "a".repeat(120),
                "🍿 Popcorn",
            )
        for (name in names) assertTrue(name, isDownloadBaseName(name))
    }

    @Test
    fun refusesPathsHiddenFilesDeviceNamesAndDisguisedNames() {
        val names =
            listOf(
                "",
                "a".repeat(121),
                "../escape",
                "folder/name",
                "folder\\name",
                "C:name",
                ".hidden",
                "name.",
                " name",
                "name ",
                "CON",
                "nul.txt",
                "com1",
                "bell\u0007",
                "line\nbreak",
                "movie\u202Egpj.exe",
                "broken\uD800",
                // Beyond the shared list: what JavaScript's trim removes and Kotlin's may not.
                "\uFEFFname",
                "name\u00A0",
                "name\u3000",
                "Lpt9.mp4",
                "mark\u200E",
                "isolate\u2068",
                "delete\u007F",
                "a<b",
                "a|b",
                "a?b",
                "a*b",
                "a\"b",
                "\uDC00lone",
            )
        for (name in names) assertFalse(name, isDownloadBaseName(name))
    }

    @Test
    fun acceptsNumberedStems() {
        for (stem in listOf("Inception (2010)", "Inception (2010) (2)", "Inception (2010) (99)", "a".repeat(120) + " (7)")) {
            assertTrue(stem, isDownloadStem(stem))
        }
        for (stem in listOf("", "../x (2)", ".hidden (2)", "a".repeat(121), "a".repeat(120) + " (100)", "a".repeat(120) + " (1)")) {
            assertFalse(stem, isDownloadStem(stem))
        }
    }

    @Test
    fun knowsTheSubtitleLanguages() {
        for (language in listOf("en", "fr", "pt", "spa", "chi")) assertTrue(language, isSubtitleLanguage(language))
        for (language in listOf("", "e", "EN", "engl", "en-US", "e1", "../", "en\n")) assertFalse(language, isSubtitleLanguage(language))
    }

    @Test
    fun takesTheFirstFreeStem() {
        val format = VideoFormat.FRAGMENTED_MP4
        assertEquals("Up (2009)", freeDownloadStem("Up (2009)", format, null) { false })
        val taken = setOf("Up (2009).mp4", "Up (2009) (2).mp4", "Up (2009) (3).en.srt")
        assertEquals("Up (2009) (3)", freeDownloadStem("Up (2009)", format, null, taken::contains))
        assertEquals("Up (2009) (4)", freeDownloadStem("Up (2009)", format, "en", taken::contains))
        assertEquals("Up (2009) (3)", freeDownloadStem("Up (2009)", format, "fr", taken::contains))
        // The other format's file doesn't take the name.
        assertEquals("Up (2009)", freeDownloadStem("Up (2009)", VideoFormat.MPEG_TS, null, taken::contains))
    }

    @Test
    fun givesUpAfterTheLastCopyNumber() {
        assertNull(freeDownloadStem("Up", VideoFormat.MPEG_TS, null) { true })
        val allButLast = (1..98).map { if (it == 1) "Up.ts" else "Up ($it).ts" }.toSet()
        assertEquals("Up (99)", freeDownloadStem("Up", VideoFormat.MPEG_TS, null, allButLast::contains))
    }

    @Test
    fun namesTheFormats() {
        assertEquals(VideoFormat.FRAGMENTED_MP4, VideoFormat.ofExtension("mp4"))
        assertEquals(VideoFormat.MPEG_TS, VideoFormat.ofExtension("ts"))
        for (extension in listOf("", "MP4", "mkv", ".mp4", "mp4 ")) assertNull(extension, VideoFormat.ofExtension(extension))
        assertEquals("video/mp4", VideoFormat.FRAGMENTED_MP4.mimeType)
        assertEquals("video/mp2t", VideoFormat.MPEG_TS.mimeType)
    }
}
