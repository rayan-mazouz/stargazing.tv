/*
 * The activity's picture-in-picture mode (AGENTS.md, Player), on devices that have the feature
 * (`FEATURE_PICTURE_IN_PICTURE`, never a device check). The whole activity, and so the app's page,
 * shrinks into the system's window; the app then shows the picture alone. The window follows what
 * the app says of the video (WindowPlayback.kt): its aspect ratio, the picture's bounds for the
 * entering animation, its buttons (back by the seek step, play or pause, forward, and the next
 * episode while there is one, in forward's place with room for three only), and whether it
 * plays, which alone lets the activity enter the window as the user leaves the app: by itself on
 * Android 12 and later (`setAutoEnterEnabled`), on the user's leave hint before. Android System
 * WebView has no Media Session of the system's, so the window shows no media controls of its own:
 * its buttons are ours (`RemoteAction`s), whose presses come back to a receiver no other app can
 * reach and go to the app, which plays, pauses, seeks or plays the next episode through its player
 * state class. Leaving the window on the app's request (the room going away mid-switch) closes it,
 * as the user's dismissing it does: the activity goes to the background, stopped. (The zoom the
 * WebView keeps from shrinking into the window is undone by its client, webview/PageScale.kt.)
 * What Android refuses of a request is asked again with less (WindowRequest.kt). The app describes
 * the video again as its page scrolls: Android is asked again only when what the window takes of it
 * changes, and the buttons are made again only when they, their names or the playing state change
 * (WindowParameters.kt). Every call is on the main thread.
 */
package tv.stargazing.app.pictureinpicture

import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Rect
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Rational
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.annotation.DrawableRes
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.content.ContextCompat
import androidx.core.util.Consumer
import tv.stargazing.app.R

/** The broadcast a button of the window sends, to this app only. */
private const val CONTROL_ACTION = "tv.stargazing.app.PICTURE_IN_PICTURE_CONTROL"

/** The extra naming the button pressed (WindowControl.id). */
private const val CONTROL_EXTRA = "control"

/**
 * The activity's picture-in-picture window, for [activity] showing the app in [webView]: tells
 * [changed] of the activity entering and leaving it, and [controlPressed] of its buttons.
 */
class PictureInPictureWindow(
    private val activity: ComponentActivity,
    private val webView: () -> WebView?,
    private val changed: (active: Boolean) -> Unit,
    private val controlPressed: (WindowControl) -> Unit,
) {
    /** Whether this device has picture-in-picture. */
    val supported: Boolean = activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)

    /** Whether the activity is in the window. */
    val active: Boolean
        get() = activity.isInPictureInPictureMode

    private var playback = WindowPlayback(playing = false, pictureSize = null, picture = null, controls = null)

    /** The parameters Android last took whole; `null` when it took less, or nothing yet. */
    private var applied: WindowParameters? = null

    /** The buttons [actions] were made for. */
    private var actionsFor: WindowButtons? = null

    private var actions: List<RemoteAction> = emptyList()

    /** How many buttons the device shows: asking Android is a call to the system. */
    private val maxButtons by lazy { activity.maxNumPictureInPictureActions }

    private val receiver =
        object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                WindowControl.of(intent.getStringExtra(CONTROL_EXTRA))?.let(controlPressed)
            }
        }

    private val modeChanged =
        Consumer<PictureInPictureModeChangedInfo> { info ->
            changed(info.isInPictureInPictureMode)
        }

    private val userLeaving = Runnable { userLeaving() }

    init {
        ContextCompat.registerReceiver(activity, receiver, IntentFilter(CONTROL_ACTION), ContextCompat.RECEIVER_NOT_EXPORTED)
        activity.addOnPictureInPictureModeChangedListener(modeChanged)
        activity.addOnUserLeaveHintListener(userLeaving)
    }

    /** Follows [playback]: the window's shape and buttons, and whether leaving the app enters it. */
    fun update(playback: WindowPlayback) {
        this.playback = playback
        if (!supported) return
        val parameters = parameters()
        if (parameters != applied) ask(parameters) { params -> activity.setPictureInPictureParams(params) }
    }

    /** Enters the window; whether the activity is in it. */
    fun enter(): Boolean {
        if (!supported) return false
        return ask(parameters()) { params -> activity.enterPictureInPictureMode(params) } ?: false
    }

    /**
     * The user is leaving the app (Home, Recents, another app): while the video plays, the
     * activity enters the window, which Android 12 and later do by themselves.
     */
    private fun userLeaving() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S || !playback.playing) return
        // Android refuses when the user only moved to another activity in the app's task (a file
        // picker the app opened): the app stays as it is.
        enter()
    }

    /** Closes the window, if the activity is in it: the activity goes to the background. */
    fun leave() {
        if (active) activity.moveTaskToBack(false)
    }

    /** Stops listening to the activity and the buttons. */
    fun release() {
        activity.removeOnPictureInPictureModeChangedListener(modeChanged)
        activity.removeOnUserLeaveHintListener(userLeaving)
        activity.unregisterReceiver(receiver)
    }

    /**
     * What [call] answers for the fullest request of [parameters] Android takes (firstAccepted),
     * remembering them as applied only when it takes them whole, so that a request with less is
     * asked again in full next time.
     */
    private fun <T> ask(
        parameters: WindowParameters,
        call: (PictureInPictureParams) -> T,
    ): T? {
        val taken = firstAccepted { request -> request to call(params(parameters, request)) }
        applied = parameters.takeIf { taken?.first == WindowRequest.FULL }
        return taken?.second
    }

    /** The parameters for the current playback, the page where the WebView shows. */
    private fun parameters(): WindowParameters {
        val page =
            webView()?.let { view ->
                val origin = IntArray(2)
                view.getLocationInWindow(origin)
                WindowRect(origin[0], origin[1], origin[0] + view.width, origin[1] + view.height)
            }
        return windowParameters(playback, page, maxButtons)
    }

    /**
     * The window's parameters, as much of [parameters] as [request] holds. Android keeps the
     * parameters a call leaves unset, so an aspect ratio still unknown (a switch to another movie
     * or episode), or left out, keeps the last one, and the window its shape.
     */
    private fun params(
        parameters: WindowParameters,
        request: WindowRequest,
    ): PictureInPictureParams {
        val builder = PictureInPictureParams.Builder().setActions(if (request.buttons) actions(parameters.buttons) else emptyList())
        val ratio = parameters.aspectRatio?.takeIf { request.aspectRatio }
        if (ratio != null) builder.setAspectRatio(Rational(ratio.width, ratio.height))
        val hint = if (ratio != null) parameters.sourceHint else parameters.page
        hint?.let { bounds -> builder.setSourceRectHint(Rect(bounds.left, bounds.top, bounds.right, bounds.bottom)) }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setAutoEnterEnabled(parameters.playing)
        return builder.build()
    }

    /** The `RemoteAction`s of [buttons], made again only when they change. */
    private fun actions(buttons: WindowButtons?): List<RemoteAction> {
        if (buttons != actionsFor) {
            actions = buttons?.let(::remoteActions) ?: emptyList()
            actionsFor = buttons
        }
        return actions
    }

    private fun remoteActions(buttons: WindowButtons): List<RemoteAction> {
        val controls = buttons.controls
        val (backward, forward) = seekIcons(controls.seekStep)
        return buttons.shown.mapNotNull { control ->
            when (control) {
                WindowControl.PLAY -> action(control, controls.play, R.drawable.picture_in_picture_play)
                WindowControl.PAUSE -> action(control, controls.pause, R.drawable.picture_in_picture_pause)
                WindowControl.SEEK_BACKWARD -> action(control, controls.seekBackward, backward)
                WindowControl.SEEK_FORWARD -> action(control, controls.seekForward, forward)
                WindowControl.NEXT_EPISODE ->
                    controls.nextEpisode?.let { label -> action(control, label, R.drawable.picture_in_picture_next_episode) }
            }
        }
    }

    private fun action(
        control: WindowControl,
        label: String,
        @DrawableRes icon: Int,
    ): RemoteAction {
        val intent = Intent(CONTROL_ACTION).setPackage(activity.packageName).putExtra(CONTROL_EXTRA, control.id)
        val pending =
            PendingIntent.getBroadcast(
                activity,
                control.ordinal,
                intent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
        return RemoteAction(Icon.createWithResource(activity, icon), label, label, pending)
    }

    /** The seek buttons' icons, which show the step. */
    private fun seekIcons(step: SeekStep): Pair<Int, Int> =
        when (step) {
            SeekStep.FIVE -> R.drawable.picture_in_picture_backward_5 to R.drawable.picture_in_picture_forward_5
            SeekStep.TEN -> R.drawable.picture_in_picture_backward_10 to R.drawable.picture_in_picture_forward_10
            SeekStep.FIFTEEN -> R.drawable.picture_in_picture_backward_15 to R.drawable.picture_in_picture_forward_15
            SeekStep.THIRTY -> R.drawable.picture_in_picture_backward_30 to R.drawable.picture_in_picture_forward_30
        }
}
