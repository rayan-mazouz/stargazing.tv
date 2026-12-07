/*
 * The host rule the stream proxy applies to every URL it accepts (the stream, each redirect, the
 * Origin and Referer it forwards): a public domain name, never an IP address, a single-label
 * name such as `localhost`, or anything under `.localhost`. It keeps the proxy from being turned
 * against the device itself or the local network by a literal address (see "Streams" in
 * AGENTS.md and docs/architecture/android.md).
 */
package tv.stargazing.app.streams

import java.net.URI
import java.net.URISyntaxException

/** The longest URL the proxy accepts, in characters; far above any real playlist or segment URL. */
const val MAX_URL_LENGTH = 8_192

private const val MAX_HOST_LENGTH = 253
private val LABEL = Regex("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")

/**
 * A label a URL parser reads as part of an IPv4 address (decimal, octal or hexadecimal digits).
 * A host whose last label looks like this is an address, whatever its other labels (the WHATWG
 * URL standard's rule, which Chromium follows).
 */
private val NUMERIC_LABEL = Regex("(?:0x[0-9a-f]*|[0-9]+)")

/**
 * Whether [host] is a public domain name: at least two dotted labels of letters, digits and
 * hyphens (an optional final dot allowed), the last not numeric, not `localhost` or under it.
 * IPv4 and IPv6 literals, single-label names and non-ASCII hosts are refused.
 */
fun isPublicDomainName(host: String): Boolean {
    val name = host.lowercase().removeSuffix(".")
    if (name.isEmpty() || name.length > MAX_HOST_LENGTH) return false
    val labels = name.split('.')
    if (labels.size < 2 || !labels.all(LABEL::matches)) return false
    if (NUMERIC_LABEL.matches(labels.last())) return false
    return labels.last() != "localhost"
}

/**
 * Parses [value] as an absolute `https:` URL on a public domain name, without credentials or a
 * fragment, or returns `null`. Characters a URL can't hold (spaces, line breaks) make it invalid,
 * so a parsed URL is always safe to send as a request line or a header value.
 */
fun parsePublicHttpsUrl(value: String): URI? {
    if (value.length > MAX_URL_LENGTH) return null
    val url =
        try {
            URI(value)
        } catch (error: URISyntaxException) {
            return null
        }
    val host = url.host ?: return null
    return when {
        !url.scheme.equals("https", ignoreCase = true) -> null
        url.rawUserInfo != null || url.rawFragment != null -> null
        !isPublicDomainName(host) -> null
        else -> url
    }
}
