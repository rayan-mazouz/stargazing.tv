/*
 * What the app asks of the picture-in-picture window, and how much of it Android takes. Android
 * refuses an aspect ratio outside the device's limits, or a new one asked too often; it drops the
 * buttons beyond what the device shows from the end of the list, so the app picks which ones show
 * (windowButtons). A refused request is asked again with less: without its aspect ratio (Android
 * keeps the last it took), then without its buttons too, so whatever else Android refuses, the
 * window still follows whether the video plays. Pure Kotlin, so the JVM tests cover it.
 */
package tv.stargazing.app.pictureinpicture

/** What one request to the window holds, from the fullest to the least. */
enum class WindowRequest(val aspectRatio: Boolean, val buttons: Boolean) {
    FULL(aspectRatio = true, buttons = true),
    WITHOUT_ASPECT_RATIO(aspectRatio = false, buttons = true),
    WITHOUT_BUTTONS(aspectRatio = false, buttons = false),
}

/**
 * What [call] answers for the fullest request Android takes, the fullest first; `null` when it
 * refuses every one (picture-in-picture turned off for the app in the system's settings).
 */
fun <T> firstAccepted(call: (WindowRequest) -> T): T? {
    for (request in WindowRequest.entries) {
        try {
            return call(request)
        } catch (_: IllegalArgumentException) {
            // An aspect ratio this device refuses: asked again with less.
        } catch (_: IllegalStateException) {
            // Aspect ratio changes asked too often, or picture-in-picture turned off: the same.
        }
    }
    return null
}

/**
 * The window's buttons, in order, for a device that shows at most [max]: back by the seek step,
 * play or pause, forward, and the next episode while there is one ([nextEpisode]), which takes
 * forward's place with room for three; play or pause alone with room for fewer; none without room.
 */
fun windowButtons(
    playing: Boolean,
    nextEpisode: Boolean,
    max: Int,
): List<WindowControl> {
    val playOrPause = if (playing) WindowControl.PAUSE else WindowControl.PLAY
    val seekButtons = listOf(WindowControl.SEEK_BACKWARD, playOrPause, WindowControl.SEEK_FORWARD)
    return when {
        max <= 0 -> emptyList()
        max < seekButtons.size -> listOf(playOrPause)
        !nextEpisode -> seekButtons
        max == seekButtons.size -> listOf(WindowControl.SEEK_BACKWARD, playOrPause, WindowControl.NEXT_EPISODE)
        else -> seekButtons + WindowControl.NEXT_EPISODE
    }
}
