/*
 * Clears what YouTube's trailer player left in the WebView (AGENTS.md, Privacy): every cookie
 * (the app sets none of its own, and third-party cookies are off, so there should be none) and
 * the WebView storage of YouTube's and Google's origins. The app's own origin is never touched.
 * Called when the trailer dialog closes, and at start in case the app quit with it open.
 */
package tv.stargazing.app.trailers

import android.webkit.CookieManager
import android.webkit.WebStorage

/**
 * The origins whose storage the player may write: its own, YouTube's, and Google's sign-in and
 * advertising origins its pages can frame.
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
    val storage = WebStorage.getInstance()
    TRAILER_STORAGE_ORIGINS.forEach(storage::deleteOrigin)
    val cookies = CookieManager.getInstance()
    cookies.removeAllCookies {
        cookies.flush()
        done()
    }
}
