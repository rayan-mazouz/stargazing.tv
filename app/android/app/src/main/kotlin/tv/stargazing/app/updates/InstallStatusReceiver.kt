/*
 * Hears how the installation of an update ends, from Android's PackageInstaller (AppUpdater.kt).
 * When Android needs the user to confirm, it shows Android's own confirmation; when the
 * installation fails or the user declines it, it tells the plugin, so the app offers to try again.
 * On success Android replaces the app, which stops this process. The receiver isn't exported: only
 * the installer's pending intent, made by this app, reaches it.
 */
package tv.stargazing.app.updates

import android.content.ActivityNotFoundException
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

/** The receiver of the installer's status. */
class InstallStatusReceiver : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        if (intent.action != INSTALL_STATUS_ACTION) return
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> confirm(context, intent)
            PackageInstaller.STATUS_SUCCESS -> Unit
            else -> InstallFailures.report()
        }
    }

    /** Shows Android's confirmation of the installation. */
    private fun confirm(
        context: Context,
        intent: Intent,
    ) {
        val confirmation = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
        if (confirmation == null) {
            InstallFailures.report()
            return
        }
        try {
            context.startActivity(confirmation.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: ActivityNotFoundException) {
            InstallFailures.report()
        }
    }
}
