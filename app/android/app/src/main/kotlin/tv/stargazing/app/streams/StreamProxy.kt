/*
 * The stream proxy's fetching: sends an accepted request (see StreamProxyRequest.kt) to the
 * stream host and relays the answer to the WebView without buffering it, or `504` when the host
 * doesn't answer in time. It follows redirects
 * itself so each target passes the same rules, never sends cookies, asks for the body as it is
 * stored (no transparent decompression, so Content-Length stays true), and passes through only
 * the status, Content-Type, Content-Length, Content-Range and Accept-Ranges. Plain JVM code: the
 * WebView client turns a ProxyResponse into a WebResourceResponse. It also sends the proxy's one
 * POST (StreamPost.kt) for our plugin: never redirected, its answer read whole up to a size cap,
 * with only its status and Content-Type.
 */
package tv.stargazing.app.streams

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.net.CookieHandler
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URI
import java.net.URL
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** Redirects followed for one request before giving up with `502`. */
const val MAX_REDIRECTS = 5

/**
 * The statuses that redirect to their Location. Any other `3xx` (`300`, `304`) isn't one the page
 * can use: it gets `502`, as the WebView can't relay it.
 */
internal val REDIRECT_STATUSES = setOf(301, 302, 303, 307, 308)

/** The encoding asked of hosts: the body as stored. A body encoded otherwise gets `502`. */
internal const val ENCODING = "identity"

/** The status of a host that can't be reached, or answers what the page can't use. */
internal const val BAD_GATEWAY = 502

/** The status of a host whose status doesn't arrive in time. */
internal const val GATEWAY_TIMEOUT = 504

/**
 * How long a host may take to answer each request (each redirect's included) with its status, in
 * milliseconds: DNS, the connection, TLS and the first byte together. Past it, `504`.
 */
const val RESPONSE_TIMEOUT_MS = 15_000

/**
 * How long a body may receive nothing, in milliseconds. Past it, reading the body fails and the
 * WebView fails the request.
 */
const val BODY_IDLE_TIMEOUT_MS = 30_000

/**
 * Ends requests whose status doesn't arrive in time: a connection's own timeouts bound the
 * connection and each read, never the whole wait. One daemon thread for every request.
 */
private val deadlines =
    ScheduledThreadPoolExecutor(1) { task -> Thread(task, "stream-proxy-deadlines").apply { isDaemon = true } }
        .apply { removeOnCancelPolicy = true }

/** How a host answered one request. */
private sealed interface HostAnswer {
    /** The host answered [status]; the body is still to read from [connection]. */
    class Status(val connection: HttpURLConnection, val status: Int) : HostAnswer

    /** The host can't be reached. */
    data object Unreachable : HostAnswer

    /** The host's status didn't arrive in time. */
    data object TimedOut : HostAnswer
}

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
 * reach a local server, and shorten the timeouts.
 */
class StreamProxy(
    private val responseTimeoutMs: Int = RESPONSE_TIMEOUT_MS,
    private val bodyIdleTimeoutMs: Int = BODY_IDLE_TIMEOUT_MS,
    private val openConnection: (URL) -> HttpURLConnection? = { it.openConnection() as? HttpURLConnection },
) {
    /**
     * Fetches [request] and returns the host's answer, or `502` when the host can't be reached,
     * redirects too often or somewhere the rules refuse, or answers in a way the page can't use (see
     * [relay]), and `504` when a host's status doesn't arrive in time. Refuses with `500`, without
     * connecting, if a default [CookieHandler] is installed, since the connection would send its
     * cookies. Blocks until the host's headers arrive: call it off the main thread.
     */
    fun fetch(request: StreamProxyRequest.Accepted): ProxyResponse {
        if (CookieHandler.getDefault() != null) return emptyResponse(500)
        var url = request.url
        repeat(MAX_REDIRECTS + 1) {
            val (connection, status) =
                when (val answer = connect(url, request.headers)) {
                    is HostAnswer.Status -> answer.connection to answer.status
                    HostAnswer.Unreachable -> return emptyResponse(BAD_GATEWAY)
                    HostAnswer.TimedOut -> return emptyResponse(GATEWAY_TIMEOUT)
                }
            if (status !in REDIRECT_STATUSES) return relay(connection, status, ranged = RANGE_HEADER in request.headers)
            val location = connection.getHeaderField("Location")
            connection.disconnect()
            url = location?.let { resolveRedirect(url, it) } ?: return emptyResponse(BAD_GATEWAY)
        }
        return emptyResponse(BAD_GATEWAY)
    }

    /**
     * Sends the one POST [request] (StreamPost.kt) and returns the host's answer read whole, with
     * its status and Content-Type only; `502` when the host can't be reached, redirects (never
     * followed: the body would go elsewhere, or the POST turn into a GET), answers what the page
     * can't use (see [relay]) or more than [MAX_STREAM_POST_RESPONSE_BYTES], or its body fails to
     * arrive, and `504` when its status doesn't arrive in time. Refuses with `500`, without
     * connecting, if a default [CookieHandler] is installed. Blocks until the whole answer arrives:
     * call it off the main thread.
     */
    fun post(request: StreamPostRequest.Accepted): ProxyResponse {
        if (CookieHandler.getDefault() != null) return emptyResponse(500)
        val (connection, status) =
            when (val answer = connect(request.url, request.headers, request.body)) {
                is HostAnswer.Status -> answer.connection to answer.status
                HostAnswer.Unreachable -> return emptyResponse(BAD_GATEWAY)
                HostAnswer.TimedOut -> return emptyResponse(GATEWAY_TIMEOUT)
            }
        val answer = relay(connection, status, ranged = false)
        val body = answer.body.use { readBounded(it, MAX_STREAM_POST_RESPONSE_BYTES) } ?: return emptyResponse(BAD_GATEWAY)
        return ProxyResponse(answer.status, answer.reasonPhrase, answer.mimeType, answer.charset, emptyMap(), ByteArrayInputStream(body))
    }

    /**
     * Opens [url] with [headers] (and sends [body], the one POST's, if any) and waits for the
     * status, at most [responseTimeoutMs] in all; past it, the deadline disconnects the connection,
     * which ends the wait.
     */
    private fun connect(url: URI, headers: Map<String, String>, body: ByteArray? = null): HostAnswer {
        val connection =
            try {
                openConnection(url.toURL())
            } catch (error: IOException) {
                null
            } ?: return HostAnswer.Unreachable
        val timedOut = AtomicBoolean(false)
        val deadline =
            deadlines.schedule(
                {
                    timedOut.set(true)
                    connection.disconnect()
                },
                responseTimeoutMs.toLong(),
                TimeUnit.MILLISECONDS,
            )
        return try {
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.connectTimeout = responseTimeoutMs
            connection.readTimeout = bodyIdleTimeoutMs
            connection.requestMethod = if (body == null) STREAM_PROXY_METHOD else STREAM_POST_METHOD
            connection.setRequestProperty("Accept-Encoding", ENCODING)
            headers.forEach(connection::setRequestProperty)
            if (body != null) {
                connection.doOutput = true
                connection.setFixedLengthStreamingMode(body.size)
                connection.outputStream.use { it.write(body) }
            }
            val status = connection.responseCode
            // A deadline that already ran has disconnected, or is disconnecting, the connection.
            if (deadline.cancel(false)) return HostAnswer.Status(connection, status)
            connection.disconnect()
            HostAnswer.TimedOut
        } catch (error: IOException) {
            deadline.cancel(false)
            connection.disconnect()
            if (timedOut.get() || error is SocketTimeoutException) HostAnswer.TimedOut else HostAnswer.Unreachable
        }
    }

    /**
     * Relays the host's answer, or `502` for one the page can't use: a status the WebView refuses,
     * a compressed body, or the whole file in answer to a range (the page would take it for the
     * range).
     */
    private fun relay(connection: HttpURLConnection, status: Int, ranged: Boolean): ProxyResponse {
        val encoding = connection.contentEncoding
        val compressed = encoding != null && !encoding.equals(ENCODING, ignoreCase = true)
        if (RELAYED_STATUSES.none { status in it } || compressed || (ranged && status == 200)) {
            connection.disconnect()
            return emptyResponse(BAD_GATEWAY)
        }
        val body =
            try {
                (if (status < 400) connection.inputStream else connection.errorStream)
                    ?: ByteArrayInputStream(ByteArray(0))
            } catch (error: IOException) {
                connection.disconnect()
                return emptyResponse(BAD_GATEWAY)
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
internal val RELAYED_STATUSES = listOf(200..299, 400..599)

/**
 * The whole of [input], or `null` when it holds more than [maxBytes] or fails to arrive (a read
 * that waits past the connection's read timeout fails).
 */
internal fun readBounded(input: InputStream, maxBytes: Int): ByteArray? {
    val output = ByteArrayOutputStream()
    val buffer = ByteArray(8_192)
    try {
        while (true) {
            val count = input.read(buffer)
            if (count < 0) return output.toByteArray()
            output.write(buffer, 0, count)
            if (output.size() > maxBytes) return null
        }
    } catch (error: IOException) {
        return null
    }
}

/** An answer with [status] and no body, for refusals and failures. */
fun emptyResponse(status: Int): ProxyResponse =
    ProxyResponse(status, reasonPhrase(status), null, null, emptyMap(), ByteArrayInputStream(ByteArray(0)))

/** A reference that names its scheme, so is resolved against nothing. */
internal val SCHEME = Regex("[A-Za-z][A-Za-z0-9+.-]*:.*")

/**
 * The target of a redirect to [location] from [from], if it passes the proxy's URL rules: a
 * reference with a scheme stands on its own, any other is resolved against [from].
 */
internal fun resolveRedirect(from: URI, location: String): URI? {
    val reference = location.trim()
    if (reference.isEmpty() || !URL_CHARACTERS.matches(reference)) return null
    val target =
        when {
            SCHEME.matches(reference) -> reference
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

/** A media type, lowercased: `video/mp2t`. */
internal val MEDIA_TYPE = Regex("[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+-]+")

/** The value of a `charset` parameter. */
internal val CHARSET = Regex("[A-Za-z0-9!#$%&'+.^_`|~-]+")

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

/** The headers passed through besides Content-Type, each with its valid values. */
internal val RELAYED_HEADERS =
    mapOf(
        "Content-Length" to Regex("[0-9]{1,18}"),
        "Content-Range" to Regex("bytes (?:[0-9]{1,18}-[0-9]{1,18}|\\*)/(?:[0-9]{1,18}|\\*)"),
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
