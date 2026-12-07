/*
 * The stream proxy's request rules: what a request to `https://localhost/stream?url=…` must look
 * like, and the only headers it may send upstream. The page asks for a stream file with
 *
 *     /stream?url=<https URL>[&origin=<https origin>][&referer=<https URL>]
 *
 * every value encoded with `encodeURIComponent`. `origin` and `referer` carry the playback
 * headers telescope declares for the stream (`Stream.headers`), which a page can't set itself.
 * Only `GET` is accepted, with an optional single-range `Range` header. Pure Kotlin, so the JVM
 * unit tests cover every rule; `StreamProxy` does the fetching.
 */
package tv.stargazing.app.streams

import java.net.URI
import java.net.URLDecoder

/** The path, on the app's own origin, that the stream proxy answers. */
const val STREAM_PROXY_PATH = "/stream"

/** A request the proxy accepted, or the status it refuses it with. */
sealed interface StreamProxyRequest {
    /** Fetch [url], sending exactly [headers] (beside the transport's own). */
    data class Accepted(val url: URI, val headers: Map<String, String>) : StreamProxyRequest

    /** Refuse with [status], without contacting anything. */
    data class Refused(val status: Int) : StreamProxyRequest
}

private val SINGLE_BYTE_RANGE = Regex("bytes=(\\d{1,18})?-(\\d{1,18})?")
private val QUERY_KEYS = setOf("url", "origin", "referer")

/**
 * Checks a request to the proxy: its [method], its [rawQuery] (still percent-encoded, as the
 * WebView reports it) and the [requestHeaders] the page sent. Returns what to fetch and the
 * headers to send, or the status to refuse it with: `405` for a method other than `GET`, `400`
 * for anything else that breaks a rule (a missing, repeated or unknown parameter, a URL that
 * isn't `https:` on a public domain name, an invalid origin, referer or range).
 */
fun parseStreamProxyRequest(
    method: String,
    rawQuery: String?,
    requestHeaders: Map<String, String>,
): StreamProxyRequest {
    if (method != "GET") return StreamProxyRequest.Refused(405)
    val parameters = parseQuery(rawQuery) ?: return badRequest
    val url = parameters["url"]?.let(::parsePublicHttpsUrl) ?: return badRequest
    val headers = linkedMapOf<String, String>()
    parameters["origin"]?.let { headers["Origin"] = parseOrigin(it) ?: return badRequest }
    parameters["referer"]?.let {
        headers["Referer"] = parsePublicHttpsUrl(it)?.toASCIIString() ?: return badRequest
    }
    headerValue(requestHeaders, "Range")?.let {
        headers["Range"] = it.takeIf(::isSingleByteRange) ?: return badRequest
    }
    return StreamProxyRequest.Accepted(url, headers)
}

private val badRequest = StreamProxyRequest.Refused(400)

/** The query's parameters, or `null` when one is unknown, repeated or badly encoded. */
private fun parseQuery(rawQuery: String?): Map<String, String>? {
    if (rawQuery.isNullOrEmpty() || rawQuery.length > 4 * MAX_URL_LENGTH) return null
    val parameters = mutableMapOf<String, String>()
    for (pair in rawQuery.split('&')) {
        val key = decode(pair.substringBefore('=')) ?: return null
        val value = decode(pair.substringAfter('=', "")) ?: return null
        if (key !in QUERY_KEYS || parameters.put(key, value) != null) return null
    }
    return parameters
}

private fun decode(value: String): String? =
    try {
        URLDecoder.decode(value, "UTF-8")
    } catch (error: IllegalArgumentException) {
        null
    }

/** `https://host[:port]`, from a bare origin (no path, query or fragment), or `null`. */
private fun parseOrigin(value: String): String? {
    val url = parsePublicHttpsUrl(value) ?: return null
    if (!url.rawPath.isNullOrEmpty() || url.rawQuery != null) return null
    val port = if (url.port == -1) "" else ":${url.port}"
    return "https://${url.host.lowercase()}$port"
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
