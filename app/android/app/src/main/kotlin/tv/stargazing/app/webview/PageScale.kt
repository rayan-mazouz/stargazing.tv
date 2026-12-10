/*
 * Keeps the page at its own scale, one CSS pixel per density-independent pixel. The app can't be
 * zoomed (the WebView's zoom gestures are off, as by default), but resizing the WebView into and
 * out of picture-in-picture leaves it a zoom (Chromium anchors the page across the resize: about
 * 1.57 on a phone, every page and reload after it zoomed in and cut off at the right). The
 * WebView's client hears of every change of scale, and undoes any the WebView took on its own.
 */
package tv.stargazing.app.webview

import kotlin.math.abs

/** How far the scale may stray from the page's, as a fraction of it, before it is undone. */
private const val SCALE_TOLERANCE = 0.001f

/** The bounds of `WebView.zoomBy`'s factor. */
private val ZOOM_FACTORS = 0.01f..100f

/**
 * The factor to zoom a WebView at [scale] (the WebView's own: pixels per CSS pixel) by, to come
 * back to the page's scale on a screen of [density]; `null` when it is there already.
 */
fun zoomToPageScale(scale: Float, density: Float): Float? {
    if (scale <= 0 || abs(scale - density) <= SCALE_TOLERANCE * density) return null
    return (density / scale).coerceIn(ZOOM_FACTORS)
}
