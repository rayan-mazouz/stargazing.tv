/*
 * The screen's orientation, held sideways while the player fills a phone's screen (the WebView has
 * no fullscreen), by the names the app asks for (`app/src/lib/platform/android-plugin.ts`).
 */
package tv.stargazing.app.screenorientation

import android.content.pm.ActivityInfo

/** The activity's requested orientation for the app's `name` of it, `null` for an unknown name. */
fun requestedOrientation(name: String): Int? =
    when (name) {
        "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        "unspecified" -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        else -> null
    }
