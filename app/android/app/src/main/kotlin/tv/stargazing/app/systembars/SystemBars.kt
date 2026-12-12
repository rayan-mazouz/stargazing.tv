/*
 * The system's bars (the status bar and the navigation bar): hidden while the player covers the
 * app's whole window (a phone held sideways, cinema mode, fullscreen), coming back with a swipe
 * from the screen's edge, and shown again when it doesn't. That is what an immersive video is on
 * Android; the app draws edge to edge and keeps its content clear of the bars with the safe-area
 * insets, so nothing else changes.
 */
package tv.stargazing.app.systembars

import android.app.Activity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/** The activity window's system bars, hidden and shown. */
class SystemBars {
    /** Hides the status and navigation bars; they come back transiently on a swipe from an edge. */
    fun hide(activity: Activity) {
        controller(activity).apply {
            hide(WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.navigationBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    /** Shows the system's bars again. */
    fun show(activity: Activity) {
        controller(activity).apply {
            show(WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.navigationBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_DEFAULT
        }
    }

    private fun controller(activity: Activity): WindowInsetsControllerCompat =
        WindowCompat.getInsetsController(activity.window, activity.window.decorView)
}
