/*
 * Hears how the installation of an update ends, from Android's PackageInstaller (AppUpdater.kt).
 * When Android needs the user to confirm, the receiver hands Android's confirmation to the plugin,
 * which shows it from the activity once the app is in front: since Android 10, an app in the
 * background (or a receiver) may not start an activity, and Android would drop the confirmation
 * without a word, leaving the update installing forever. When the installation fails or the user
 * declines it, it tells the plugin, so the app offers to try again. On success Android replaces
 * the app, which stops this process. The receiver isn't exported: only the installer's pending
 * intent, made by this app, reaches it.
 */
package tv.stargazing.app.updates

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import androidx.core.content.IntentCompat

/** The action of the installer's status intents. */
const val INSTALL_STATUS_ACTION = "tv.stargazing.app.updates.INSTALL_STATUS"

/** Where the receiver reports a failed installation: the plugin, while it is loaded. */
object InstallFailures {
    @Volatile var listener: (() -> Unit)? = null

    fun report() {
        listener?.invoke()
    }
}

/**
 * Android's confirmation of an installation, waiting until the plugin shows it from the activity
 * in front. Only the latest one is kept: an earlier one belongs to an abandoned installation.
 */
object InstallConfirmations {
    private var waiting: Intent? = null

    /** Called once a confirmation is waiting: the plugin, while it is loaded. */
    @Volatile var listener: (() -> Unit)? = null

    /** Keeps [confirmation] until it is taken, and tells the listener. */
    fun offer(confirmation: Intent) {
        synchronized(this) { waiting = confirmation }
        listener?.invoke()
    }

    /** The waiting confirmation, which is no longer waiting; `null` when there is none. */
    fun take(): Intent? =
        synchronized(this) {
            val confirmation = waiting
            waiting = null
            confirmation
        }
}

/** The receiver of the installer's status. */
class InstallStatusReceiver : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        if (intent.action != INSTALL_STATUS_ACTION) return
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirmation = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
                if (confirmation == null) InstallFailures.report() else InstallConfirmations.offer(confirmation)
            }
            PackageInstaller.STATUS_SUCCESS -> Unit
            else -> InstallFailures.report()
        }
    }
}
