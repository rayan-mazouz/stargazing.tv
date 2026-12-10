/*
 * What one call to Android's picture-in-picture window carries, as plain values: its buttons,
 * aspect ratio, the bounds its entering animation starts from, and whether leaving the app enters
 * it. The app describes the video again as the page scrolls, often with nothing of it changed for
 * the window (the picture partly scrolled off, or moved by less than a pixel): equal parameters
 * need no call, and the same buttons no new `RemoteAction`s. Pure Kotlin, so the JVM tests cover it.
 */
package tv.stargazing.app.pictureinpicture

/** The buttons the window shows ([shown], in order), with the names and seek step of [controls]. */
data class WindowButtons(val controls: WindowControls, val shown: List<WindowControl>)

/** Everything a call to the window carries, for its fullest request (WindowRequest.FULL). */
data class WindowParameters(
    val playing: Boolean,
    /** The window's buttons; `null` while no video is open. */
    val buttons: WindowButtons?,
    /** The window's aspect ratio; `null` while the picture's size is unknown. */
    val aspectRatio: Ratio?,
    /**
     * Where the entering animation starts from, for the fullest request ([sourceHint]); `null`
     * before the WebView shows.
     */
    val sourceHint: WindowRect?,
    /** The page's bounds in the window, where a request without the aspect ratio starts from. */
    val page: WindowRect?,
)

/**
 * The parameters for [playback], on a page showing at [page] in the window (`null` before the
 * WebView shows), on a device showing at most [maxButtons] buttons.
 */
fun windowParameters(
    playback: WindowPlayback,
    page: WindowRect?,
    maxButtons: Int,
): WindowParameters {
    val size = playback.pictureSize
    val buttons =
        playback.controls?.let { controls ->
            WindowButtons(controls, windowButtons(playback.playing, controls.nextEpisode != null, maxButtons))
        }
    return WindowParameters(
        playing = playback.playing,
        buttons = buttons,
        aspectRatio = size?.let(::windowAspectRatio),
        sourceHint = page?.let { sourceHint(playback.picture, size, it) },
        page = page,
    )
}
