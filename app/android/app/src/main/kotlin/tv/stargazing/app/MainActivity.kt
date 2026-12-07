/*
 * The app's only activity: Capacitor's bridge activity, which hosts the WebView showing the
 * bundled build, set up for stargazing.tv. Before the app loads, it checks the WebView is recent
 * enough (WebViewRequirement.kt) and shows a plain native page asking to update it otherwise.
 * Once the bridge exists, it installs the app's WebView client (the stream proxy and the
 * navigation rules) and makes sure no cookie reaches the stream proxy's connections.
 */
package tv.stargazing.app

import android.widget.TextView
import androidx.webkit.WebViewCompat
import com.getcapacitor.BridgeActivity
import java.net.CookieHandler
import tv.stargazing.app.webview.AppWebViewClient
import tv.stargazing.app.webview.MINIMUM_CHROMIUM_VERSION
import tv.stargazing.app.webview.isWebViewSupported

/** The activity every launch, App Link and recents entry opens. */
class MainActivity : BridgeActivity() {
    override fun load() {
        val webView = WebViewCompat.getCurrentWebViewPackage(this)
        if (webView == null || !isWebViewSupported(webView.packageName, webView.versionName)) {
            showWebViewUpdatePage(webView?.versionName)
            return
        }
        super.load()
        // Capacitor's cookie plugin installs a process-wide CookieHandler as it loads, through which
        // every HttpURLConnection, the stream proxy's included, would send the WebView's cookies.
        // The app sends no cookies anywhere, and the proxy refuses to connect while one is installed.
        CookieHandler.setDefault(null)
        // Until the page paints, the WebView shows the theme's background instead of white.
        bridge.webView.setBackgroundColor(getColor(R.color.background))
        bridge.setWebViewClient(AppWebViewClient(bridge))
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
