/*
 * The trailer player's requests (AGENTS.md, Trailers). YouTube's embedded player refuses to play
 * without a web origin in the referrer, so the WebView's GET requests to
 * `https://www.youtube-nocookie.com`, and only those, are made here with the website's origin as
 * their `Referer`. The rest of the request is the WebView's own `Accept`, `Accept-Language` and
 * `User-Agent`, without cookies; the answer comes back with its type and the headers that shape
 * how the page treats it, never with its cookies. A redirect is followed only within the
 * player's origin. Whatever can't be relayed as the WebView would (a redirect elsewhere, a
 * failure, a status the WebView refuses) is left to the WebView, which then requests it itself.
 * Plain JVM code: the WebView client turns the answer into a WebResourceResponse.
 */
package tv.stargazing.app.trailers

import java.io.ByteArrayInputStream
import java.io.IOException
import java.net.CookieHandler
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import tv.stargazing.app.streams.RESPONSE_TIMEOUT_MS
import tv.stargazing.app.streams.DisconnectingInputStream
import tv.stargazing.app.streams.MAX_REDIRECTS
import tv.stargazing.app.streams.ProxyResponse
import tv.stargazing.app.streams.BODY_IDLE_TIMEOUT_MS
import tv.stargazing.app.streams.parseContentType
import tv.stargazing.app.streams.reasonPhrase

/** The host of YouTube's privacy-enhanced player, the one the app frames. */
const val TRAILER_PLAYER_HOST = "www.youtube-nocookie.com"

/** The website's origin, sent as the referrer of the player's requests. */
const val WEBSITE_REFERRER = "https://stargazing.tv/"

/** The WebView's request headers sent along, by name. */
private val FORWARDED_REQUEST_HEADERS = listOf("Accept", "Accept-Language", "User-Agent")

/** The answer's headers relayed to the WebView (Content-Type travels as the media type). */
private val RELAYED_RESPONSE_HEADERS =
    listOf(
        "Cache-Control",
        "Content-Security-Policy",
        "Cross-Origin-Embedder-Policy",
        "Cross-Origin-Opener-Policy",
        "Cross-Origin-Resource-Policy",
        "Permissions-Policy",
        "X-Content-Type-Options",
        "Access-Control-Allow-Origin",
        "Access-Control-Allow-Credentials",
    )

/** Whether a request with [method] to [url] is one of the player's that this makes itself. */
fun isTrailerPlayerRequest(method: String, url: URI): Boolean =
    method == "GET" &&
        url.scheme.equals("https", ignoreCase = true) &&
        url.host.equals(TRAILER_PLAYER_HOST, ignoreCase = true) &&
        (url.port == -1 || url.port == 443) &&
        url.rawUserInfo == null

/**
 * The headers of the player's request: the WebView's [headers] among the forwarded ones (its
 * [userAgent] when the request carries none), and the website as the referrer.
 */
fun trailerRequestHeaders(headers: Map<String, String>, userAgent: String): Map<String, String> {
    val forwarded =
        FORWARDED_REQUEST_HEADERS.mapNotNull { name ->
            headers.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.let { name to it.value }
        }.toMap()
    return mapOf("User-Agent" to userAgent) + forwarded + ("Referer" to WEBSITE_REFERRER)
}

/** The answer's headers relayed to the WebView, read through [header]. */
fun trailerResponseHeaders(header: (String) -> String?): Map<String, String> =
    RELAYED_RESPONSE_HEADERS.mapNotNull { name -> header(name)?.trim()?.let { name to it } }.toMap()

/** The statuses the WebView can relay: `WebResourceResponse` refuses the others. */
private val RELAYED_STATUSES = (200..299) + (400..599)

/**
 * Makes the player's requests. [openConnection] opens a connection to a URL; tests replace it to
 * reach a local server.
 */
class TrailerPlayerRequests(
    private val openConnection: (URL) -> HttpURLConnection? = { it.openConnection() as? HttpURLConnection },
) {
    /**
     * Fetches [url] with [headers] (from [trailerRequestHeaders]), or returns `null` to leave the
     * request to the WebView. Never sends cookies: with a default [CookieHandler] installed, it
     * leaves every request to the WebView. Blocks until the answer's headers arrive: call it off
     * the main thread.
     */
    fun fetch(url: URI, headers: Map<String, String>): ProxyResponse? {
        if (CookieHandler.getDefault() != null) return null
        var target = url
        repeat(MAX_REDIRECTS + 1) {
            val connection = connect(target, headers) ?: return null
            val status = connection.responseCode
            if (status !in 300..399) return relay(connection, status)
            val location = connection.getHeaderField("Location")
            connection.disconnect()
            target = location?.let { sameOriginRedirect(target, it) } ?: return null
        }
        return null
    }

    private fun connect(url: URI, headers: Map<String, String>): HttpURLConnection? {
        val connection =
            try {
                openConnection(url.toURL())
            } catch (error: IOException) {
                null
            } ?: return null
        return try {
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.connectTimeout = RESPONSE_TIMEOUT_MS
            connection.readTimeout = BODY_IDLE_TIMEOUT_MS
            connection.requestMethod = "GET"
            // The body is relayed as it arrives, so it must arrive uncompressed.
            connection.setRequestProperty("Accept-Encoding", "identity")
            headers.forEach(connection::setRequestProperty)
            connection.responseCode
            connection
        } catch (error: IOException) {
            connection.disconnect()
            null
        }
    }

    private fun relay(connection: HttpURLConnection, status: Int): ProxyResponse? {
        val encoding = connection.contentEncoding
        if (status !in RELAYED_STATUSES || (encoding != null && !encoding.equals("identity", ignoreCase = true))) {
            connection.disconnect()
            return null
        }
        val body =
            try {
                (if (status < 400) connection.inputStream else connection.errorStream)
                    ?: ByteArrayInputStream(ByteArray(0))
            } catch (error: IOException) {
                connection.disconnect()
                return null
            }
        val contentType = parseContentType(connection.getHeaderField("Content-Type"))
        return ProxyResponse(
            status = status,
            reasonPhrase = reasonPhrase(status),
            mimeType = contentType?.first,
            charset = contentType?.second,
            headers = trailerResponseHeaders(connection::getHeaderField),
            body = DisconnectingInputStream(body, connection),
        )
    }
}

/** The redirect target [location], resolved against [from], if it stays on the player's origin. */
internal fun sameOriginRedirect(from: URI, location: String): URI? =
    try {
        from.resolve(location.trim()).takeIf { isTrailerPlayerRequest("GET", it) }
    } catch (error: IllegalArgumentException) {
        null
    }
