/*
 * Unit tests of what the app says of its video for the picture-in-picture window
 * (WindowPlayback.kt): what is read and what is refused, the window's aspect ratio within
 * Android's limits, and the picture's bounds in the window.
 */
package tv.stargazing.app.pictureinpicture

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WindowPlaybackTest {
    private val controls =
        mapOf(
            "seekStep" to 10L,
            "play" to "Play",
            "pause" to "Pause",
            "seekBackward" to "Back 10 seconds",
            "seekForward" to "Forward 10 seconds",
        )

    private val full =
        mapOf(
            "playing" to true,
            "width" to 1920L,
            "height" to 1080L,
            "picture" to mapOf("left" to 0L, "top" to 0.125, "width" to 1L, "height" to 0.25),
            "controls" to controls,
        )

    @Test
    fun readsAFullDescription() {
        assertEquals(
            WindowPlayback(
                playing = true,
                pictureSize = Ratio(1920, 1080),
                picture = PageRect(0.0, 0.125, 1.0, 0.25),
                controls = WindowControls(SeekStep.TEN, "Play", "Pause", "Back 10 seconds", "Forward 10 seconds", null),
            ),
            readWindowPlayback(full),
        )
    }

    @Test
    fun readsPlayingAlone() {
        assertEquals(WindowPlayback(false, null, null, null), readWindowPlayback(mapOf("playing" to false)))
    }

    @Test
    fun refusesAnythingElse() {
        val refused =
            listOf(
                null,
                "playing",
                emptyMap<String, Any?>(),
                mapOf("playing" to "true"),
                full - "playing",
                full - "height",
                full + ("width" to 0L),
                full + ("width" to 1920.5),
                full + ("height" to 16_385L),
                full + ("picture" to null),
                full + ("picture" to mapOf("left" to 0L, "top" to 0L, "width" to 0L, "height" to 10L)),
                full + ("picture" to mapOf("left" to Double.NaN, "top" to 0L, "width" to 10L, "height" to 10L)),
                full + ("picture" to mapOf("left" to 1e9, "top" to 0L, "width" to 1L, "height" to 1L)),
                full + ("picture" to mapOf("left" to 0L, "top" to 0L, "width" to 10L)),
                full + ("controls" to (controls + ("seekStep" to 20L))),
                full + ("controls" to (controls + ("seekStep" to 10.0))),
                full + ("controls" to (controls - "pause")),
                full + ("controls" to (controls + ("play" to ""))),
                full + ("controls" to (controls + ("play" to "x".repeat(201)))),
                full + ("controls" to (controls + ("nextEpisode" to ""))),
                full + ("controls" to (controls + ("nextEpisode" to null))),
                full + ("controls" to (controls + ("nextEpisode" to 1L))),
                full + ("controls" to "controls"),
            )
        for (value in refused) assertNull(value.toString(), readWindowPlayback(value))
    }

    @Test
    fun readsTheNextEpisodesName() {
        val playback = readWindowPlayback(full + ("controls" to (controls + ("nextEpisode" to "Next episode"))))
        assertEquals("Next episode", playback?.controls?.nextEpisode)
    }

    @Test
    fun readsEverySeekStep() {
        for ((seconds, step) in listOf(5L to SeekStep.FIVE, 15L to SeekStep.FIFTEEN, 30L to SeekStep.THIRTY)) {
            val playback = readWindowPlayback(full + ("controls" to (controls + ("seekStep" to seconds))))
            assertEquals(step, playback?.controls?.seekStep)
        }
    }

    @Test
    fun keepsAPicturesOwnAspectRatio() {
        assertEquals(Ratio(1920, 1080), windowAspectRatio(Ratio(1920, 1080)))
        assertEquals(Ratio(1920, 816), windowAspectRatio(Ratio(1920, 816)))
        assertEquals(Ratio(1080, 1920), windowAspectRatio(Ratio(1080, 1920)))
    }

    @Test
    fun narrowsAWiderOrTallerPictureToAndroidsLimits() {
        assertEquals(Ratio(239, 100), windowAspectRatio(Ratio(2560, 1000)))
        // A letterboxed 1080p a little past 2.39:1 (one provider's 1920 × 802).
        assertEquals(Ratio(239, 100), windowAspectRatio(Ratio(1920, 802)))
        assertEquals(Ratio(100, 239), windowAspectRatio(Ratio(400, 1000)))
    }

    /** A page of 1080 × 2000 pixels, below a status bar of 128. */
    private val page = WindowRect(0, 128, 1080, 2128)

    @Test
    fun placesThePictureInTheWindow() {
        val picture = PageRect(0.0, 0.0625, 1.0, 0.30375)
        assertEquals(WindowRect(0, 253, 1080, 861), windowRect(picture, Ratio(1920, 1080), page))
    }

    @Test
    fun placesNoPictureOutsideThePage() {
        assertNull(windowRect(PageRect(0.0, -0.1, 1.0, 0.30375), Ratio(1920, 1080), page))
        assertNull(windowRect(PageRect(0.5, 0.0, 0.75, 0.3), Ratio(1920, 1080), page))
    }

    @Test
    fun placesNoPictureTheWindowWouldShowAskew() {
        assertNull(windowRect(PageRect(0.0, 0.0, 1.0, 0.2), Ratio(2560, 1000), page))
    }

    @Test
    fun startsTheAnimationFromThePicture() {
        val picture = PageRect(0.0, 0.0625, 1.0, 0.30375)
        assertEquals(WindowRect(0, 253, 1080, 861), sourceHint(picture, Ratio(1920, 1080), page))
    }

    @Test
    fun startsTheAnimationFromTheWholePageWithoutAPictureToShow() {
        assertEquals(page, sourceHint(null, Ratio(1920, 1080), page))
        assertEquals(page, sourceHint(PageRect(0.0, 0.0625, 1.0, 0.30375), null, page))
        // Scrolled partly off the page.
        assertEquals(page, sourceHint(PageRect(0.0, -0.1, 1.0, 0.30375), Ratio(1920, 1080), page))
        // Narrowed to Android's limits.
        assertEquals(page, sourceHint(PageRect(0.0, 0.0, 1.0, 0.2), Ratio(2560, 1000), page))
    }
}
