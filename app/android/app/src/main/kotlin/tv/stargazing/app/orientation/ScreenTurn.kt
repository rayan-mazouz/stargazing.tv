/*
 * The player's fullscreen control on a phone: the WebView has no fullscreen, and the player
 * covers the whole screen when the phone is held sideways, so the control turns the screen
 * instead. Turning locks the activity sideways (or upright, to leave), then gives the screen back
 * to the sensor as soon as the phone is held that way, so turning the phone afterwards works as
 * it always does. With auto-rotate off in the system's settings, a sideways screen stays locked
 * until the control is pressed again or the player closes, and an upright one is given back at
 * once (the system then keeps it upright). The angles are read from the device's natural
 * orientation, a phone's being upright; the app shows the control only on a phone-sized screen.
 */
package tv.stargazing.app.orientation

import android.app.Activity
import android.content.pm.ActivityInfo
import android.provider.Settings
import android.view.OrientationEventListener

/** How far, in degrees, the phone may lean from straight and still count as held that way. */
private const val HELD_TOLERANCE_DEGREES = 30

/** Turns the activity's screen sideways or upright, then frees it once the phone is held so. */
class ScreenTurn(private val activity: Activity) {
    private var listener: OrientationEventListener? = null

    /** Turns the screen sideways (`true`) or upright, until the phone is held that way. */
    fun turn(sideways: Boolean) {
        stopListening()
        activity.requestedOrientation =
            if (sideways) {
                ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            } else {
                ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            }
        val held =
            object : OrientationEventListener(activity) {
                override fun onOrientationChanged(degrees: Int) {
                    if (degrees != ORIENTATION_UNKNOWN && heldAs(degrees, sideways)) free()
                }
            }
        if (!autoRotates() || !held.canDetectOrientation()) {
            if (!sideways) free()
            return
        }
        listener = held
        held.enable()
    }

    /** Gives the screen back to the sensor and the system's settings. */
    fun free() {
        stopListening()
        activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }

    private fun stopListening() {
        listener?.disable()
        listener = null
    }

    private fun autoRotates(): Boolean =
        Settings.System.getInt(activity.contentResolver, Settings.System.ACCELEROMETER_ROTATION, 0) == 1
}

/** Whether a phone leaning `degrees` from upright (clockwise) is held sideways, or upright. */
private fun heldAs(degrees: Int, sideways: Boolean): Boolean {
    val fromUpright = minOf(degrees % 180, 180 - degrees % 180)
    return if (sideways) {
        fromUpright >= 90 - HELD_TOLERANCE_DEGREES
    } else {
        fromUpright <= HELD_TOLERANCE_DEGREES
    }
}
