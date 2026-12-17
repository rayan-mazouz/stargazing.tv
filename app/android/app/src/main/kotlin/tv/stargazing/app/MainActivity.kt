/*
 * The app's only activity: Capacitor's bridge activity, which hosts the WebView showing the
 * bundled build, set up for stargazing.tv. Before the app loads, it checks the WebView is recent
 * enough (WebViewRequirement.kt) and shows a plain native page asking to update it otherwise.
 * Once the bridge exists, it installs the app's WebView client (the stream proxy, the trailer
 * player's referrer and the navigation rules), keeps the WebView to one window and third-party
 * cookies off, clears what the trailer player may have left, and keeps the status bar hidden:
 * the app is fullscreen, the bar coming back with a swipe from the screen's top edge. It draws
 * behind the camera hole, which the page doesn't keep clear of (systembars/PageInsets.kt). The
 * navigation bar is the player's to hide (ShellPlugin.setImmersive, systembars/SystemBars.kt).
 * Capacitor's `WebView` plugin is replaced by one without methods (LockedWebViewPlugin.kt); ours
 * is ShellPlugin.kt.
 */
package tv.stargazing.app

import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import android.webkit.CookieManager
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewCompat
import com.getcapacitor.BridgeActivity
import tv.stargazing.app.systembars.PageInsets
import tv.stargazing.app.systembars.SAFE_AREA_CHROMIUM_VERSION
import tv.stargazing.app.trailers.clearTrailerData
import tv.stargazing.app.webview.AppWebViewClient
import tv.stargazing.app.webview.LockedWebViewPlugin
import tv.stargazing.app.webview.MINIMUM_CHROMIUM_VERSION
import tv.stargazing.app.webview.chromiumMajorVersion
import tv.stargazing.app.webview.isWebViewSupported

/** The activity every launch, App Link and recents entry opens. */
class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Plugins registered here come after Capacitor's own, so this one replaces its `WebView`.
        registerPlugin(LockedWebViewPlugin::class.java)
        registerPlugin(ShellPlugin::class.java)
        super.onCreate(savedInstanceState)
        drawIntoCameraHole()
        hideStatusBar()
        // Capacitor's SystemBars plugin shows every bar as it loads, posted to this thread: hidden
        // again after it, so the page never lays out below the status bar.
        Handler(Looper.getMainLooper()).post(::hideStatusBar)
    }

    /**
     * The window draws behind the camera hole on the short edges, as it does from Android 15 for
     * an app drawing edge to edge: before, Android keeps a sideways window off the hole's edge.
     */
    private fun drawIntoCameraHole() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return
        window.attributes = window.attributes.apply {
            layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
    }

    /** The status bar hides again whenever the window takes the focus back (a dialog, PiP). */
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideStatusBar()
    }

    /** Hides the status bar: the app is fullscreen, the bar transient on a swipe from the top. */
    private fun hideStatusBar() {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.hide(WindowInsetsCompat.Type.statusBars())
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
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
        val chromium = chromiumMajorVersion(webView.packageName, webView.versionName) ?: 0
        ViewCompat.setOnApplyWindowInsetsListener(
            window.decorView,
            PageInsets(safeArea = chromium >= SAFE_AREA_CHROMIUM_VERSION)
        )
        ViewCompat.requestApplyInsets(window.decorView)
        // With one window, a `target="_blank"` link (a person's profiles) navigates this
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
