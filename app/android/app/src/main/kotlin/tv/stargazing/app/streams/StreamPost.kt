/*
 * The stream proxy's one POST (packages/stream-proxy/rules.json, `post`), the only exception to its
 * GET, by the owner's decision: Moviez's stream request, which its API checks by `Origin`, a header
 * a page can't send and Moviez's CORS answer refuses. The WebView's shouldInterceptRequest never
 * sees a request's body, so the page asks our plugin instead (ShellPlugin.postStream), with the
 * URL, the header set and the body, and the plugin applies these rules before StreamProxy.post
 * sends it: exactly that URL and set, and a body holding one token, read as UTF-8 up to a size cap.
 * Anything else is refused with `400`, without contacting anything. StreamProxyRulesTest holds the
 * constants to the shared rules.
 */
package tv.stargazing.app.streams

import java.net.URI

/** The method of the one POST. */
internal const val STREAM_POST_METHOD = "POST"

/** The only URL the proxy posts to, matched exactly. */
internal const val STREAM_POST_URL = "https://api.moviez.ac/api/v2/stream"

/** The only header set the POST names. */
internal const val STREAM_POST_HEADER_SET = "moviez"

/** The Content-Type sent with the body. */
internal const val STREAM_POST_CONTENT_TYPE = "application/json"

/** The body: one JSON object holding Moviez's signed token, nothing else. */
internal val STREAM_POST_BODY = Regex("\\{\"t\":\"[A-Za-z0-9._~+/=-]{1,2048}\"\\}")

/** The longest body accepted, in UTF-8 bytes. */
internal const val MAX_STREAM_POST_BODY_BYTES = 4_096

/** The longest answer read from the host, in bytes; a longer one is a `502`. */
internal const val MAX_STREAM_POST_RESPONSE_BYTES = 65_536

/** The POST the plugin accepted, or the status it refuses it with. */
sealed interface StreamPostRequest {
    /** Post [body] to [url], sending exactly [headers] (beside the transport's own). */
    class Accepted(val url: URI, val headers: Map<String, String>, val body: ByteArray) : StreamPostRequest

    /** Refuse with [status], without contacting anything. */
    data class Refused(val status: Int) : StreamPostRequest
}

/**
 * Checks a POST the page asks of the plugin: its [url], the [headerSet] it names and its [body],
 * each `null` when the page gave none or not as text. Returns what to send (the set's playback
 * headers and the Content-Type; StreamProxy adds Accept-Encoding), or `400`.
 */
fun parseStreamPostRequest(
    url: String?,
    headerSet: String?,
    body: String?,
): StreamPostRequest {
    if (url != STREAM_POST_URL || headerSet != STREAM_POST_HEADER_SET || body == null) return refusedPost
    val bytes = body.toByteArray(Charsets.UTF_8)
    if (bytes.size > MAX_STREAM_POST_BODY_BYTES || !STREAM_POST_BODY.matches(body)) return refusedPost
    val target = parsePublicHttpsUrl(url) ?: return refusedPost
    val playback = PLAYBACK_HEADERS[headerSet] ?: return refusedPost
    return StreamPostRequest.Accepted(target, playback + ("Content-Type" to STREAM_POST_CONTENT_TYPE), bytes)
}

private val refusedPost = StreamPostRequest.Refused(BAD_REQUEST)
