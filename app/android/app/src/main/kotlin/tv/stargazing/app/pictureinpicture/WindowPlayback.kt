/*
 * How the video plays, as the app describes it for the picture-in-picture window
 * (`setPictureInPicture`, from `app/src/lib/platform/android-picture-in-picture.ts`): whether it
 * plays, the picture's size and where it shows in the page (as fractions of the page's size, which
 * hold whatever the WebView's scale), and the window's buttons with their names, read from plain
 * JSON values (json/JsonValues.kt) and checked, since any page could call the plugin. Also the
 * window's shape it comes to: Android refuses an aspect ratio beyond 2.39:1 either way, and wants
 * the picture's bounds in the window's pixels, inside the page, for its entering animation (the
 * whole page when there are none to give).
 * Pure Kotlin, so the JVM tests cover it.
 */
package tv.stargazing.app.pictureinpicture

import kotlin.math.roundToInt

/** The widest aspect ratio Android's picture-in-picture window takes, either way: 2.39:1. */
const val MAX_WINDOW_RATIO = 2.39

/** The longest name the app gives a button; the app's own are a few words. */
private const val MAX_LABEL_LENGTH = 200

/** The largest picture side, in pixels, the app may describe: beyond 8K, it is no video size. */
private const val MAX_PICTURE_SIDE = 16_384

/** The farthest the picture may be described from the page, in page sizes (it may be scrolled off). */
private const val MAX_PAGE_FRACTION = 100.0

/** The seek steps the app offers (its "Seek step" setting), each with its own buttons' icons. */
enum class SeekStep(val seconds: Long) {
    FIVE(5),
    TEN(10),
    FIFTEEN(15),
    THIRTY(30),
}

/** The window's buttons, with the names the app gives them (through its i18n layer). */
data class WindowControls(
    val seekStep: SeekStep,
    val play: String,
    val pause: String,
    val seekBackward: String,
    val seekForward: String,
    /** The next-episode button's name; `null` while there is no next episode. */
    val nextEpisode: String?,
)

/** A rectangle in the page, in fractions of the page's width and height. */
data class PageRect(val left: Double, val top: Double, val width: Double, val height: Double)

/** A rectangle in the window, in pixels. */
data class WindowRect(val left: Int, val top: Int, val right: Int, val bottom: Int)

/** A width-to-height ratio, as Android's `Rational` takes it. */
data class Ratio(val width: Int, val height: Int)

/** What the app said of the video. */
data class WindowPlayback(
    val playing: Boolean,
    /** The picture's size in pixels; `null` until the video's is known. */
    val pictureSize: Ratio?,
    /** Where the picture shows in the page; `null` when it doesn't. */
    val picture: PageRect?,
    /** The window's buttons; `null` while no video is open. */
    val controls: WindowControls?,
)

/** A button of the window, as the app is told it was pressed. */
enum class WindowControl(val id: String) {
    PLAY("play"),
    PAUSE("pause"),
    SEEK_BACKWARD("seekBackward"),
    SEEK_FORWARD("seekForward"),
    NEXT_EPISODE("nextEpisode"),
    ;

    companion object {
        /** The control named [id], `null` for any other value. */
        fun of(id: Any?): WindowControl? = entries.firstOrNull { it.id == id }
    }
}

/**
 * The playback [value] describes (`{ playing, width?, height?, picture?, controls? }`), or
 * `null` when it isn't one.
 */
fun readWindowPlayback(value: Any?): WindowPlayback? {
    if (value !is Map<*, *>) return null
    val playing = value["playing"] as? Boolean ?: return null
    val pictureSize =
        if (value.containsKey("width") || value.containsKey("height")) {
            val width = side(value["width"]) ?: return null
            val height = side(value["height"]) ?: return null
            Ratio(width, height)
        } else {
            null
        }
    val picture = if (value.containsKey("picture")) readPageRect(value["picture"]) ?: return null else null
    val controls = if (value.containsKey("controls")) readControls(value["controls"]) ?: return null else null
    return WindowPlayback(playing, pictureSize, picture, controls)
}

private fun side(value: Any?): Int? = (value as? Long)?.takeIf { it in 1..MAX_PICTURE_SIDE }?.toInt()

private fun readPageRect(value: Any?): PageRect? {
    if (value !is Map<*, *>) return null
    val left = fraction(value["left"]) ?: return null
    val top = fraction(value["top"]) ?: return null
    val width = fraction(value["width"])?.takeIf { it > 0 } ?: return null
    val height = fraction(value["height"])?.takeIf { it > 0 } ?: return null
    return PageRect(left, top, width, height)
}

/** A fraction of the page's size: JSON gives a whole one as a long, any other as a double. */
private fun fraction(value: Any?): Double? {
    val number =
        when (value) {
            is Long -> value.toDouble()
            is Double -> value
            else -> return null
        }
    return number.takeIf { it.isFinite() && it in -MAX_PAGE_FRACTION..MAX_PAGE_FRACTION }
}

private fun readControls(value: Any?): WindowControls? {
    if (value !is Map<*, *>) return null
    val seekStep = SeekStep.entries.firstOrNull { it.seconds == value["seekStep"] } ?: return null
    return WindowControls(
        seekStep,
        play = label(value["play"]) ?: return null,
        pause = label(value["pause"]) ?: return null,
        seekBackward = label(value["seekBackward"]) ?: return null,
        seekForward = label(value["seekForward"]) ?: return null,
        nextEpisode = if (value.containsKey("nextEpisode")) label(value["nextEpisode"]) ?: return null else null,
    )
}

private fun label(value: Any?): String? = (value as? String)?.takeIf { it.isNotBlank() && it.length <= MAX_LABEL_LENGTH }

/**
 * The window's aspect ratio for a picture of [size]: the picture's own, or the nearest Android
 * takes (2.39:1 either way) for one wider or taller.
 */
fun windowAspectRatio(size: Ratio): Ratio {
    val ratio = size.width.toDouble() / size.height
    return when {
        ratio > MAX_WINDOW_RATIO -> Ratio((MAX_WINDOW_RATIO * 100).roundToInt(), 100)
        ratio < 1 / MAX_WINDOW_RATIO -> Ratio(100, (MAX_WINDOW_RATIO * 100).roundToInt())
        else -> size
    }
}

/**
 * The bounds of [picture] in the window, for a page showing at [page] in it; `null` when the
 * picture isn't whole inside the page (scrolled partly off), or the window's aspect ratio isn't
 * the picture's: Android then ignores the bounds, or animates them askew.
 */
fun windowRect(
    picture: PageRect,
    size: Ratio,
    page: WindowRect,
): WindowRect? {
    if (windowAspectRatio(size) != size) return null
    val width = page.right - page.left
    val height = page.bottom - page.top
    val bounds =
        WindowRect(
            left = page.left + (picture.left * width).roundToInt(),
            top = page.top + (picture.top * height).roundToInt(),
            right = page.left + ((picture.left + picture.width) * width).roundToInt(),
            bottom = page.top + ((picture.top + picture.height) * height).roundToInt(),
        )
    val inside = bounds.left >= page.left && bounds.top >= page.top && bounds.right <= page.right && bounds.bottom <= page.bottom
    return bounds.takeIf { inside && it.right > it.left && it.bottom > it.top }
}

/**
 * The bounds the window's entering animation starts from, for a page showing at [page] in the
 * window: the picture's ([windowRect]) when it shows whole at the window's aspect ratio, the whole
 * page otherwise. Android can't be told of no bounds: a call giving none, or empty ones, keeps the
 * last it was given (`PictureInPictureParams.copyOnlySet`), which would animate from where the
 * picture once was. The whole page stands for none: it is where Android's animation without
 * bounds starts from, and Android 12 and later ignore it unless its shape is the window's.
 */
fun sourceHint(
    picture: PageRect?,
    size: Ratio?,
    page: WindowRect,
): WindowRect {
    if (picture == null || size == null) return page
    return windowRect(picture, size, page) ?: page
}
