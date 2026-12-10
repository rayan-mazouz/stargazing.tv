/*
 * Unit tests of what the app asks of the picture-in-picture window (WindowRequest.kt): a request
 * Android refuses asked again with less, and the buttons within what the device shows.
 */
package tv.stargazing.app.pictureinpicture

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WindowRequestTest {
    @Test
    fun asksTheFullRequestFirst() {
        val asked = mutableListOf<WindowRequest>()
        assertEquals("taken", firstAccepted { request -> asked += request; "taken" })
        assertEquals(listOf(WindowRequest.FULL), asked)
    }

    @Test
    fun leavesTheAspectRatioOutThenTheButtonsWhenRefused() {
        val asked = mutableListOf<WindowRequest>()
        val taken =
            firstAccepted { request ->
                asked += request
                if (request.aspectRatio) throw IllegalArgumentException("Aspect ratio is too extreme")
                if (request.buttons) throw IllegalArgumentException("Refused")
                request
            }
        assertEquals(WindowRequest.WITHOUT_BUTTONS, taken)
        assertEquals(
            listOf(WindowRequest.FULL, WindowRequest.WITHOUT_ASPECT_RATIO, WindowRequest.WITHOUT_BUTTONS),
            asked,
        )
        assertEquals(listOf(false, false), listOf(taken?.aspectRatio, taken?.buttons))
    }

    @Test
    fun leavesTheAspectRatioOutWhenItChangesTooOften() {
        val taken =
            firstAccepted { request ->
                if (request.aspectRatio) throw IllegalStateException("Too many PiP aspect ratio change requests")
                request
            }
        assertEquals(WindowRequest.WITHOUT_ASPECT_RATIO, taken)
    }

    @Test
    fun answersNothingWhenEveryRequestIsRefused() {
        assertNull(firstAccepted<Boolean> { throw IllegalStateException("Device doesn't support picture-in-picture mode.") })
    }

    @Test
    fun showsBackPlayOrPauseAndForwardWithRoomForThree() {
        val seek = listOf(WindowControl.SEEK_BACKWARD, WindowControl.PAUSE, WindowControl.SEEK_FORWARD)
        assertEquals(seek, windowButtons(playing = true, nextEpisode = false, max = 3))
        assertEquals(seek, windowButtons(playing = true, nextEpisode = false, max = 5))
        assertEquals(
            listOf(WindowControl.SEEK_BACKWARD, WindowControl.PLAY, WindowControl.SEEK_FORWARD),
            windowButtons(playing = false, nextEpisode = false, max = 3),
        )
    }

    @Test
    fun keepsPlayOrPauseAloneWithRoomForFewer() {
        assertEquals(listOf(WindowControl.PAUSE), windowButtons(playing = true, nextEpisode = false, max = 2))
        assertEquals(listOf(WindowControl.PLAY), windowButtons(playing = false, nextEpisode = false, max = 1))
    }

    @Test
    fun showsNoButtonWithoutRoom() {
        assertEquals(emptyList<WindowControl>(), windowButtons(playing = true, nextEpisode = false, max = 0))
        assertEquals(emptyList<WindowControl>(), windowButtons(playing = true, nextEpisode = false, max = -1))
    }

    @Test
    fun putsTheNextEpisodeInForwardsPlaceWithRoomForThree() {
        assertEquals(
            listOf(WindowControl.SEEK_BACKWARD, WindowControl.PAUSE, WindowControl.NEXT_EPISODE),
            windowButtons(playing = true, nextEpisode = true, max = 3),
        )
    }

    @Test
    fun showsAllFourButtonsWithRoomForFour() {
        val all = listOf(WindowControl.SEEK_BACKWARD, WindowControl.PLAY, WindowControl.SEEK_FORWARD, WindowControl.NEXT_EPISODE)
        assertEquals(all, windowButtons(playing = false, nextEpisode = true, max = 4))
        assertEquals(all, windowButtons(playing = false, nextEpisode = true, max = 5))
    }

    @Test
    fun keepsPlayOrPauseAloneWithRoomForFewerThanThreeAndANextEpisode() {
        assertEquals(listOf(WindowControl.PAUSE), windowButtons(playing = true, nextEpisode = true, max = 2))
        assertEquals(emptyList<WindowControl>(), windowButtons(playing = true, nextEpisode = true, max = 0))
    }
}
