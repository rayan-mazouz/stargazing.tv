/*
 * The app's only activity: Capacitor's bridge activity, which hosts the WebView showing the
 * bundled build, set up for stargazing.tv. Before the app loads, it checks the WebView is recent
 * enough (WebViewRequirement.kt) and shows a plain native page asking to update it otherwise.
 * Once the bridge exists, it installs the app's WebView client (the stream proxy, the trailer
 * player's referrer and the navigation rules), keeps the WebView to one window and third-party
 * cookies off, and clears what the trailer player may have left. Capacitor's `WebView` plugin is
 * replaced by one without methods (LockedWebViewPlugin.kt); ours is ShellPlugin.kt.
 */
package tv.stargazing.app

import android.os.Bundle
import android.webkit.CookieManager
import android.widget.TextView
import androidx.webkit.WebViewCompat
import com.getcapacitor.BridgeActivity
import tv.stargazing.app.trailers.clearTrailerData
import tv.stargazing.app.webview.AppWebViewClient
import tv.stargazing.app.webview.LockedWebViewPlugin
import tv.stargazing.app.webview.MINIMUM_CHROMIUM_VERSION
import tv.stargazing.app.webview.isWebViewSupported

/** The activity every launch, App Link and recents entry opens. */
class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Plugins registered here come after Capacitor's own, so this one replaces its `WebView`.
        registerPlugin(LockedWebViewPlugin::class.java)
        registerPlugin(ShellPlugin::class.java)
        super.onCreate(savedInstanceState)
    }

    override fun load() {
        val webView = WebViewCompat.getCurrentWebViewPackage(this)
        if (webView == null || !isWebViewSupported(webView.packageName, webView.versionName)) {
            showWebViewUpdatePage(webView?.versionName)
            return
        }
        super.load()
        // Until the page paints, the WebView shows the theme's background instead of white.
        bridge.webView.setBackgroundColor(getColor(R.color.background))
        bridge.setWebViewClient(AppWebViewClient(bridge))
        // With one window, a `target="_blank"` link (IMDb, a person's profiles) navigates this
        // WebView, so the client's navigation rules send it to the system browser. With several,
        // it would ask for a new window, which nothing creates, and the link would do nothing.
        bridge.webView.settings.setSupportMultipleWindows(false)
        // Off by default; set here so no library's default can turn them on.
        CookieManager.getInstance().setAcceptThirdPartyCookies(bridge.webView, false)
        // The app may have quit with the trailer dialog open.
        clearTrailerData {}
    }

    /** Replaces the WebView with a page asking to update Android System WebView. */
    private fun showWebViewUpdatePage(installedVersion: String?) {
        setContentView(R.layout.webview_update)
        findViewById<TextView>(R.id.webview_update_message).text =
            getString(R.string.webview_update_message, MINIMUM_CHROMIUM_VERSION)
        findViewById<TextView>(R.id.webview_update_installed).text =
            getString(R.string.webview_update_installed, installedVersion ?: getString(R.string.webview_update_none))
    }
}
