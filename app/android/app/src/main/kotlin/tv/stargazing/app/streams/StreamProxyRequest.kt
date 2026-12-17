/*
 * The stream proxy's request rules: what a request to `https://localhost/stream?url=…&headers=…`
 * must look like, and the only headers it may send upstream. The page asks for a stream file with
 *
 *     /stream?url=<https URL, encoded with encodeURIComponent>&headers=<header set>
 *
 * Only `GET` is accepted, with an optional single-range `Range` header: the WebView never hands
 * over a request's body, so even the proxy's one POST is refused here (`405`), and the page sends
 * it through our plugin instead (StreamPost.kt). Upstream, the proxy sends
 * the playback headers of the set the page names (PlaybackHeaders.kt) and that `Range`, nothing
 * else. Pure Kotlin, so the JVM unit tests cover every rule; `StreamProxy` does the fetching.
 */
package tv.stargazing.app.streams

import java.net.URI
import java.net.URLDecoder

/** The path, on the app's own origin, that the stream proxy answers. */
const val STREAM_PROXY_PATH = "/stream"

/** The only method the proxy accepts. */
internal const val STREAM_PROXY_METHOD = "GET"

/** The query's parameter naming the file's URL. */
internal const val URL_PARAMETER = "url"

/** The query's parameter naming the playback header set the file's host needs. */
internal const val HEADER_SET_PARAMETER = "headers"

/** The only request header the page may send. */
internal const val RANGE_HEADER = "Range"

/** The status of a request with another method. */
internal const val METHOD_NOT_ALLOWED = 405

/** The status of a request that breaks any other rule. */
internal const val BAD_REQUEST = 400

/** A request the proxy accepted, or the status it refuses it with. */
sealed interface StreamProxyRequest {
    /** Fetch [url], sending exactly [headers] (beside the transport's own). */
    data class Accepted(val url: URI, val headers: Map<String, String>) : StreamProxyRequest

    /** Refuse with [status], without contacting anything. */
    data class Refused(val status: Int) : StreamProxyRequest
}

/** One byte range; at most 15 digits a bound, so every bound is a safe integer on desktop too. */
internal val SINGLE_BYTE_RANGE = Regex("bytes=([0-9]{1,15})?-([0-9]{1,15})?")

/**
 * Checks a request to the proxy: its [method], its [rawQuery] (still percent-encoded, as the
 * WebView reports it) and the [requestHeaders] the page sent. Returns what to fetch and the
 * headers to send (the playback headers of the set it names, and the page's `Range`), or the
 * status to refuse it with: `405` for a method other than `GET`, `400` for anything else that
 * breaks a rule (a missing, repeated or unknown parameter, a URL that isn't `https:` on a public
 * domain name, a header set telescope has none of, an invalid range).
 */
fun parseStreamProxyRequest(
    method: String,
    rawQuery: String?,
    requestHeaders: Map<String, String>,
): StreamProxyRequest {
    if (method != STREAM_PROXY_METHOD) return StreamProxyRequest.Refused(METHOD_NOT_ALLOWED)
    val parameters = parseQuery(rawQuery) ?: return badRequest
    if (parameters.size != 2) return badRequest
    val url = parameters[URL_PARAMETER]?.let(::parsePublicHttpsUrl) ?: return badRequest
    val headerSet = parameters[HEADER_SET_PARAMETER]?.let(PLAYBACK_HEADERS::get) ?: return badRequest
    val headers = LinkedHashMap(headerSet)
    // A field value's surrounding whitespace isn't part of it (RFC 9110, 5.5).
    headerValue(requestHeaders, RANGE_HEADER)?.trim(' ', '\t')?.let {
        headers[RANGE_HEADER] = it.takeIf(::isSingleByteRange) ?: return badRequest
    }
    return StreamProxyRequest.Accepted(url, headers)
}

private val badRequest = StreamProxyRequest.Refused(BAD_REQUEST)

/**
 * The query's parameters, or `null` when one is unknown, repeated or badly encoded. Empty pairs
 * (`url=…&`) are skipped, as the page's own URLSearchParams does.
 */
private fun parseQuery(rawQuery: String?): Map<String, String>? {
    if (rawQuery.isNullOrEmpty() || rawQuery.length > 4 * MAX_URL_LENGTH) return null
    val parameters = mutableMapOf<String, String>()
    for (pair in rawQuery.split('&').filter(String::isNotEmpty)) {
        val key = decode(pair.substringBefore('=')) ?: return null
        val value = decode(pair.substringAfter('=', "")) ?: return null
        if (key != URL_PARAMETER && key != HEADER_SET_PARAMETER) return null
        if (parameters.put(key, value) != null) return null
    }
    return parameters
}

private fun decode(value: String): String? =
    try {
        URLDecoder.decode(value, "UTF-8")
    } catch (error: IllegalArgumentException) {
        null
    }

/** Whether [value] is one byte range (`bytes=0-499`, `bytes=500-`, `bytes=-500`), in order. */
private fun isSingleByteRange(value: String): Boolean {
    val match = SINGLE_BYTE_RANGE.matchEntire(value) ?: return false
    val (start, end) = match.destructured
    if (start.isEmpty()) return end.isNotEmpty()
    return end.isEmpty() || start.toLong() <= end.toLong()
}

/** The value of header [name] in [headers], whatever its case. */
private fun headerValue(headers: Map<String, String>, name: String): String? =
    headers.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value
