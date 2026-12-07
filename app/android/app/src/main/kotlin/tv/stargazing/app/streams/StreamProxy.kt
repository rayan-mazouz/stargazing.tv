/*
 * The stream proxy's fetching: sends an accepted request (see StreamProxyRequest.kt) to the
 * stream host and relays the answer to the WebView without buffering it. It follows redirects
 * itself so each target passes the same rules, never sends cookies, asks for the body as it is
 * stored (no transparent decompression, so Content-Length stays true), and passes through only
 * the status, Content-Type, Content-Length, Content-Range and Accept-Ranges. Plain JVM code: the
 * WebView client turns a ProxyResponse into a WebResourceResponse.
 */
package tv.stargazing.app.streams

import java.io.ByteArrayInputStream
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.net.CookieHandler
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL

/** Redirects followed for one request before giving up with `502`. */
const val MAX_REDIRECTS = 5

/**
 * The statuses that redirect to their Location. Any other `3xx` (`300`, `304`) isn't one the page
 * can use: it gets `502`, as the WebView can't relay it.
 */
private val REDIRECT_STATUSES = setOf(301, 302, 303, 307, 308)

/** How long to wait for a stream host to accept the connection, in milliseconds. */
const val CONNECT_TIMEOUT_MS = 15_000

/** How long to wait for the next bytes of an answer, in milliseconds. */
const val READ_TIMEOUT_MS = 30_000

/** What the proxy answers the WebView: a status, the headers it may pass through, and a body. */
class ProxyResponse(
    val status: Int,
    val reasonPhrase: String,
    /** The media type from Content-Type (`video/mp2t`), lowercased, if valid. */
    val mimeType: String?,
    /** The `charset` parameter of Content-Type, if any. */
    val charset: String?,
    /** Content-Length, Content-Range and Accept-Ranges, when the host sent valid ones. */
    val headers: Map<String, String>,
    /** The body, streamed from the host; closing it closes the connection. */
    val body: InputStream,
)

/**
 * Fetches accepted requests. [openConnection] opens a connection to a URL; tests replace it to
 * reach a local server.
 */
class StreamProxy(
    private val openConnection: (URL) -> HttpURLConnection? = { it.openConnection() as? HttpURLConnection },
) {
    /**
     * Fetches [request] and returns the host's answer, or `502` when the host can't be reached,
     * redirects too often or somewhere the rules refuse, or answers in a way the page can't use (see
     * [relay]). Refuses with `500`, without connecting, if
     * a default [CookieHandler] is installed, since the connection would send its cookies.
     * Blocks until the host's headers arrive: call it off the main thread.
     */
    fun fetch(request: StreamProxyRequest.Accepted): ProxyResponse {
        if (CookieHandler.getDefault() != null) return emptyResponse(500)
        var url = request.url
        repeat(MAX_REDIRECTS + 1) {
            val connection = connect(url, request.headers) ?: return emptyResponse(502)
            val status = connection.responseCode
            if (status !in REDIRECT_STATUSES) return relay(connection, status, ranged = "Range" in request.headers)
            val location = connection.getHeaderField("Location")
            connection.disconnect()
            url = location?.let { resolveRedirect(url, it) } ?: return emptyResponse(502)
        }
        return emptyResponse(502)
    }

    /** Opens [url] with [headers] and waits for the status, or returns `null` on a network failure. */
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
            connection.connectTimeout = CONNECT_TIMEOUT_MS
            connection.readTimeout = READ_TIMEOUT_MS
            connection.requestMethod = "GET"
            connection.setRequestProperty("Accept-Encoding", "identity")
            headers.forEach(connection::setRequestProperty)
            connection.responseCode
            connection
        } catch (error: IOException) {
            connection.disconnect()
            null
        }
    }

    /**
     * Relays the host's answer, or `502` for one the page can't use: a status the WebView refuses,
     * a compressed body, or the whole file in answer to a range (the page would take it for the
     * range).
     */
    private fun relay(connection: HttpURLConnection, status: Int, ranged: Boolean): ProxyResponse {
        val encoding = connection.contentEncoding
        val compressed = encoding != null && !encoding.equals("identity", ignoreCase = true)
        if (status !in RELAYED_STATUSES || compressed || (ranged && status == 200)) {
            connection.disconnect()
            return emptyResponse(502)
        }
        val body =
            try {
                (if (status < 400) connection.inputStream else connection.errorStream)
                    ?: ByteArrayInputStream(ByteArray(0))
            } catch (error: IOException) {
                connection.disconnect()
                return emptyResponse(502)
            }
        val contentType = parseContentType(connection.getHeaderField("Content-Type"))
        return ProxyResponse(
            status = status,
            reasonPhrase = reasonPhrase(status),
            mimeType = contentType?.first,
            charset = contentType?.second,
            headers = relayedHeaders(connection::getHeaderField),
            body = DisconnectingInputStream(body, connection),
        )
    }
}

/**
 * The statuses the WebView can relay (`WebResourceResponse` refuses the others, redirects
 * included, which the proxy follows itself).
 */
private val RELAYED_STATUSES = (200..299) + (400..599)

/** An answer with [status] and no body, for refusals and failures. */
fun emptyResponse(status: Int): ProxyResponse =
    ProxyResponse(status, reasonPhrase(status), null, null, emptyMap(), ByteArrayInputStream(ByteArray(0)))

/** A reference that names its scheme, so is resolved against nothing. */
private val SCHEME = Regex("^[A-Za-z][A-Za-z0-9+.-]*:")

/**
 * The target of a redirect to [location] from [from], if it passes the proxy's URL rules: a
 * reference with a scheme stands on its own, any other is resolved against [from].
 */
internal fun resolveRedirect(from: URI, location: String): URI? {
    val reference = location.trim()
    if (reference.isEmpty() || !URL_CHARACTERS.matches(reference)) return null
    val target =
        when {
            SCHEME.containsMatchIn(reference) -> reference
            // URI.resolve drops the last path segment here, which RFC 3986 (5.2.2) keeps.
            reference.startsWith('?') -> from.toString().substringBefore('?') + reference
            else ->
                try {
                    from.resolve(reference).toString()
                } catch (error: IllegalArgumentException) {
                    return null
                }
        }
    return parsePublicHttpsUrl(target)
}

private val MEDIA_TYPE = Regex("[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+-]+")
private val CHARSET = Regex("[a-z0-9!#$%&'+.^_`|~-]+", RegexOption.IGNORE_CASE)

/** The media type and charset of a Content-Type value, or `null` when it isn't valid. */
internal fun parseContentType(value: String?): Pair<String, String?>? {
    if (value == null) return null
    val parts = value.split(';').map { it.trim() }
    val mediaType = parts.first().lowercase().takeIf(MEDIA_TYPE::matches) ?: return null
    val charset =
        parts
            .drop(1)
            .firstOrNull { it.startsWith("charset=", ignoreCase = true) }
            ?.substringAfter('=')
            ?.trim('"')
            ?.takeIf(CHARSET::matches)
    return mediaType to charset
}

private val RELAYED_HEADERS =
    mapOf(
        "Content-Length" to Regex("\\d{1,18}"),
        "Content-Range" to Regex("bytes (?:\\d{1,18}-\\d{1,18}|\\*)/(?:\\d{1,18}|\\*)"),
        "Accept-Ranges" to Regex("bytes|none"),
    )

/** The headers passed through to the WebView, each only when its value is valid. */
internal fun relayedHeaders(header: (String) -> String?): Map<String, String> =
    RELAYED_HEADERS.mapNotNull { (name, pattern) ->
        header(name)?.trim()?.takeIf(pattern::matches)?.let { name to it }
    }.toMap()

private val REASON_PHRASES =
    mapOf(
        200 to "OK",
        206 to "Partial Content",
        400 to "Bad Request",
        403 to "Forbidden",
        404 to "Not Found",
        405 to "Method Not Allowed",
        416 to "Range Not Satisfiable",
        429 to "Too Many Requests",
        500 to "Internal Server Error",
        502 to "Bad Gateway",
        503 to "Service Unavailable",
        504 to "Gateway Timeout",
    )

/**
 * A reason phrase for [status]. The WebView requires one, HTTP/2 answers carry none, and a host's
 * own phrase is text from outside, so the proxy always uses its own.
 */
internal fun reasonPhrase(status: Int): String = REASON_PHRASES[status] ?: "Status $status"

/** A body that closes its connection when the WebView closes it (done, or cancelled). */
internal class DisconnectingInputStream(
    body: InputStream,
    private val connection: HttpURLConnection,
) : FilterInputStream(body) {
    override fun close() {
        try {
            super.close()
        } finally {
            connection.disconnect()
        }
    }
}
