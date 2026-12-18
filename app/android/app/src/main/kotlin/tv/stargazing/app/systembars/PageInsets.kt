/*
 * What the page keeps clear of, set on the window's decor view in place of Capacitor's own
 * handling (its SystemBars plugin's `insetsHandling` is `disable`): the bars on screen (the
 * navigation bar; the status bar and a window's caption only where the system keeps them shown,
 * as in a tablet's windowed mode, since the app hides the status bar) and the keyboard, but not
 * the camera hole. The hole is small and in the middle of an edge, over the header's empty middle
 * in portrait and in the page's side margin held sideways; keeping clear of it, as Capacitor
 * does, left a band of the background along that edge. Otherwise it follows Capacitor: from
 * Chromium 140, the WebView turns the insets it receives into the page's safe-area insets, which
 * the app's frame pads with; before, it can't, and the decor view is padded instead.
 */
package tv.stargazing.app.systembars

import android.view.View
import androidx.core.graphics.Insets
import androidx.core.view.OnApplyWindowInsetsListener
import androidx.core.view.WindowInsetsCompat

/** The first Chromium whose WebView turns the insets it receives into safe-area insets. */
const val SAFE_AREA_CHROMIUM_VERSION = 140

/** The decor view's insets listener, for a WebView that reads them ([safeArea]) or not. */
class PageInsets(private val safeArea: Boolean) : OnApplyWindowInsetsListener {
    override fun onApplyWindowInsets(view: View, insets: WindowInsetsCompat): WindowInsetsCompat {
        // Hidden bars, the status bar's included, have no insets.
        val bar = insets.getInsets(WindowInsetsCompat.Type.systemBars())
        val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
        val keyboardShown = insets.isVisible(WindowInsetsCompat.Type.ime())
        // A docked keyboard covers the navigation bar's bottom; the decor view is padded for it.
        val bottom = if (keyboardShown) maxOf(0, bar.bottom - keyboard.bottom) else bar.bottom
        val page = Insets.of(bar.left, bar.top, bar.right, bottom)
        val keyboardPadding = if (keyboardShown) keyboard.bottom else 0
        if (safeArea) {
            view.setPadding(0, 0, 0, keyboardPadding)
            return withBars(insets, page)
        }
        view.setPadding(page.left, page.top, page.right, page.bottom + keyboardPadding)
        // Not consumed: Chromium wouldn't recompute its insets (issues.chromium.org/461332423).
        return withBars(insets, Insets.NONE)
    }

    /** [insets] with [bars] for every bar and none for the camera hole. */
    private fun withBars(insets: WindowInsetsCompat, bars: Insets): WindowInsetsCompat =
        WindowInsetsCompat.Builder(insets)
            .setInsets(WindowInsetsCompat.Type.systemBars(), bars)
            .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
            .setDisplayCutout(null)
            .build()
}
