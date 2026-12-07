/*
 * Where a navigation of the WebView may go. The WebView shows only the app: its own origin
 * (`https://localhost`), never the stream proxy's path as a page. An `https:` link to anywhere
 * else opens in the system browser; every other scheme (`intent:`, `tel:`, `file:`, plain
 * `http:`, …) is refused. Pure Kotlin, so the JVM unit tests cover every case.
 */
package tv.stargazing.app.webview

import java.net.URI
import java.net.URISyntaxException
import tv.stargazing.app.streams.STREAM_PROXY_PATH
import tv.stargazing.app.streams.parsePublicHttpsUrl

/** What the WebView does with a navigation. */
sealed interface Navigation {
    /** A page of the app: the WebView loads it. */
    data object App : Navigation

    /** A web page elsewhere: the system browser opens [url], the WebView stays where it is. */
    data class External(val url: URI) : Navigation

    /** Anything else: nothing happens. */
    data object Refused : Navigation
}

/**
 * Decides where a navigation to [url] goes, for an app served at [appOrigin]
 * (`https://localhost`).
 */
fun navigationFor(url: String, appOrigin: URI): Navigation {
    val target =
        try {
            URI(url)
        } catch (error: URISyntaxException) {
            return Navigation.Refused
        }
    if (isAppUrl(target, appOrigin)) {
        return if (target.rawPath == STREAM_PROXY_PATH) Navigation.Refused else Navigation.App
    }
    return parsePublicHttpsUrl(url)?.let(Navigation::External) ?: Navigation.Refused
}

/** Whether [url] is on [appOrigin] (same scheme, host and port), with no credentials. */
fun isAppUrl(url: URI, appOrigin: URI): Boolean =
    url.scheme.equals(appOrigin.scheme, ignoreCase = true) &&
        url.host.equals(appOrigin.host, ignoreCase = true) &&
        url.port == appOrigin.port &&
        url.rawUserInfo == null
