/*
 * Unit tests of what one call to the picture-in-picture window carries (WindowParameters.kt): the
 * same parameters, and the same buttons, for a scroll that changes nothing the window takes; new
 * ones when the picture moves, the video plays or pauses, or the buttons' names change.
 */
package tv.stargazing.app.pictureinpicture

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WindowParametersTest {
    /** A page of 1080 × 2000 pixels, below a status bar of 128. */
    private val page = WindowRect(0, 128, 1080, 2128)

    private val controls =
        WindowControls(
            SeekStep.TEN,
            play = "Play",
            pause = "Pause",
            seekBackward = "Back 10 seconds",
            seekForward = "Forward 10 seconds",
            nextEpisode = null,
        )

    private val playback =
        WindowPlayback(
            playing = true,
            pictureSize = Ratio(1920, 1080),
            picture = PageRect(0.0, 0.125, 1.0, 0.25),
            controls = controls,
        )

    private fun parameters(playback: WindowPlayback): WindowParameters = windowParameters(playback, page, maxButtons = 3)

    @Test
    fun carriesTheButtonsTheAspectRatioAndThePicturesBounds() {
        assertEquals(
            WindowParameters(
                playing = true,
                buttons =
                    WindowButtons(
                        controls,
                        listOf(WindowControl.SEEK_BACKWARD, WindowControl.PAUSE, WindowControl.SEEK_FORWARD),
                    ),
                aspectRatio = Ratio(1920, 1080),
                sourceHint = WindowRect(0, 378, 1080, 878),
                page = page,
            ),
            parameters(playback),
        )
    }

    @Test
    fun staysTheSameForAScrollOfLessThanAPixel() {
        val scrolled = playback.copy(picture = PageRect(0.0, 0.1251, 1.0, 0.25))
        assertEquals(parameters(playback), parameters(scrolled))
    }

    @Test
    fun staysTheSameWhileThePictureIsScrolledPartlyOff() {
        val partlyOff = parameters(playback.copy(picture = PageRect(0.0, -0.125, 1.0, 0.25)))
        assertEquals(page, partlyOff.sourceHint)
        assertEquals(partlyOff, parameters(playback.copy(picture = PageRect(0.0, -0.0625, 1.0, 0.25))))
    }

    @Test
    fun followsThePictureAsItMovesKeepingTheButtons() {
        val before = parameters(playback)
        val after = parameters(playback.copy(picture = PageRect(0.0, 0.25, 1.0, 0.25)))
        assertEquals(WindowRect(0, 628, 1080, 1128), after.sourceHint)
        assertEquals(before.buttons, after.buttons)
    }

    @Test
    fun changesTheButtonsAsTheVideoPausesOrTheirNamesChange() {
        val playing = parameters(playback).buttons
        val paused = parameters(playback.copy(playing = false)).buttons
        assertEquals(listOf(WindowControl.SEEK_BACKWARD, WindowControl.PLAY, WindowControl.SEEK_FORWARD), paused?.shown)
        assertNotEquals(playing, parameters(playback.copy(controls = controls.copy(pause = "Pausa"))).buttons)
        assertNotEquals(playing, parameters(playback.copy(controls = controls.copy(seekStep = SeekStep.THIRTY))).buttons)
    }

    @Test
    fun startsFromTheWholePageWithoutAPictureToShow() {
        val unknownSize = parameters(playback.copy(pictureSize = null))
        assertNull(unknownSize.aspectRatio)
        assertEquals(page, unknownSize.sourceHint)
    }

    @Test
    fun carriesNoButtonsWithoutAVideoAndNoBoundsBeforeTheWebViewShows() {
        assertNull(parameters(playback.copy(controls = null)).buttons)
        val hidden = windowParameters(playback, page = null, maxButtons = 3)
        assertEquals(listOf(null, null), listOf(hidden.sourceHint, hidden.page))
    }
}
