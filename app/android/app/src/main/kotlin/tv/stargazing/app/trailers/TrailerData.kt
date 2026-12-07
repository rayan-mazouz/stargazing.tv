/*
 * Clears what YouTube's trailer player left in the WebView (AGENTS.md, Privacy): every cookie
 * (the app sets none of its own, and third-party cookies are off, so there should be none) and
 * the WebView storage of YouTube's and Google's sites. The app's own origin is never touched.
 * Called when the trailer dialog opens (before its frame loads) and closes, and at start in case
 * the app quit with it open.
 */
package tv.stargazing.app.trailers

import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import android.webkit.WebStorage
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewFeature
import java.util.concurrent.Executor

/**
 * The sites whose data the player may write: its own, YouTube's, and Google's sign-in and
 * advertising sites its pages can frame. Each covers its subdomains.
 */
val TRAILER_SITES = listOf("youtube-nocookie.com", "youtube.com", "google.com", "doubleclick.net")

/**
 * The origins of [TRAILER_SITES] the player is known to write, for a WebView that can't delete a
 * site's browsing data: [WebStorage.deleteOrigin] clears only their quota-managed storage.
 */
val TRAILER_STORAGE_ORIGINS =
    listOf(
        "https://$TRAILER_PLAYER_HOST",
        "https://www.youtube.com",
        "https://youtube.com",
        "https://m.youtube.com",
        "https://www.google.com",
        "https://accounts.google.com",
        "https://googleads.g.doubleclick.net",
        "https://static.doubleclick.net",
    )

/** Clears the player's cookies and storage, then calls [done]. Call it on the main thread. */
fun clearTrailerData(done: () -> Unit) {
    clearTrailerStorage {
        val cookies = CookieManager.getInstance()
        cookies.removeAllCookies {
            cookies.flush()
            done()
        }
    }
}

/**
 * Clears all the browsing data of [TRAILER_SITES] (DOM storage, Cache Storage and service workers
 * included) where the WebView can, the quota-managed storage of [TRAILER_STORAGE_ORIGINS]
 * otherwise, then calls [done] on the main thread.
 */
private fun clearTrailerStorage(done: () -> Unit) {
    val storage = WebStorage.getInstance()
    if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) {
        // Every callback runs on the main thread, so the count needs no lock.
        val mainThread = Handler(Looper.getMainLooper())
        val onMainThread = Executor { mainThread.post(it) }
        var remaining = TRAILER_SITES.size
        for (site in TRAILER_SITES) {
            WebStorageCompat.deleteBrowsingDataForSite(storage, site, onMainThread) {
                remaining -= 1
                if (remaining == 0) done()
            }
        }
    } else {
        TRAILER_STORAGE_ORIGINS.forEach(storage::deleteOrigin)
        done()
    }
}
