/*
 * Our own Capacitor plugin, `Shell`: what the app asks of the Android shell
 * (`app/src/lib/platform/android-plugin.ts`). For now, clearing what the trailer player left,
 * when its dialog opens and closes. Every method is harmless whatever page calls it.
 */
package tv.stargazing.app

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import tv.stargazing.app.trailers.clearTrailerData as clearTrailerPlayerData

/** The app's plugin. */
@CapacitorPlugin(name = "Shell")
class ShellPlugin : Plugin() {
    /** Clears the trailer player's cookies and storage (TrailerData.kt). */
    @PluginMethod
    fun clearTrailerData(call: PluginCall) {
        bridge.executeOnMainThread { clearTrailerPlayerData { call.resolve() } }
    }
}
