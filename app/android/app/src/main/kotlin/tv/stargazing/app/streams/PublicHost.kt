/*
 * The URL rules the stream proxy applies to every URL it accepts (the stream, each redirect, the
 * Origin and Referer it forwards): `https:`, written with URL characters only, on a public domain
 * name, never an IP address, a single-label name such as `localhost`, or anything under
 * `.localhost`. They keep the proxy from being turned against the device itself or the local
 * network by a literal address (see "Streams" in AGENTS.md and docs/architecture/android.md).
 */
package tv.stargazing.app.streams

import java.net.URI
import java.net.URISyntaxException

/** The longest URL the proxy accepts, in characters; far above any real playlist or segment URL. */
const val MAX_URL_LENGTH = 8_192

/**
 * The characters a URL may hold: RFC 3986's, without `#` (no fragment) or brackets (no IPv6
 * literal), each `%` starting an escape. Spaces, line breaks and non-ASCII characters are refused,
 * so a URL is always safe to send as a request line or a header value.
 */
internal val URL_CHARACTERS = Regex("(?:[A-Za-z0-9._~!$&'()*+,;=:@/?-]|%[0-9A-Fa-f]{2})*")

/** How a URL the proxy accepts starts, in any case: an `https:` URL with an authority. */
internal const val URL_PREFIX = "https://"

/** A URL's authority: a host and an optional port, without credentials. */
internal val AUTHORITY = Regex("([^:]*)(?::([0-9]{1,5}))?")

/** The highest port; the lowest is 1. */
internal const val MAX_PORT = 65_535

/** The longest host, without its optional final dot. */
internal const val MAX_HOST_LENGTH = 253

/** The fewest labels a host has. */
internal const val MIN_LABELS = 2

/** A label of a domain name: letters, digits and inner hyphens. */
internal val LABEL = Regex("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")

/**
 * The last label of a domain name, which starts with a letter: a host whose last label is numeric
 * is an IPv4 address in some notation (`127.1`, `0x7f.1`), and `java.net.URI` reads no host at
 * all when it starts with a digit.
 */
internal val LAST_LABEL = Regex("[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?")

/** Last labels that name the device itself. */
internal val LOCAL_NAMES = setOf("localhost")

/**
 * Whether [host] is a public domain name: at least two dotted labels of letters, digits and
 * hyphens (an optional final dot allowed), the last starting with a letter and not `localhost`.
 * IPv4 and IPv6 literals, single-label names and non-ASCII hosts are refused.
 */
fun isPublicDomainName(host: String): Boolean {
    val name = host.lowercase().removeSuffix(".")
    if (name.isEmpty() || name.length > MAX_HOST_LENGTH) return false
    val labels = name.split('.')
    if (labels.size < MIN_LABELS || !labels.all(LABEL::matches)) return false
    return LAST_LABEL.matches(labels.last()) && labels.last() !in LOCAL_NAMES
}

/**
 * Parses [value] as an absolute `https:` URL on a public domain name, with an optional port, without
 * credentials or a fragment, written with URL characters only, or returns `null`. The rules read
 * the URL as written: `java.net.URI` alone would accept non-ASCII characters and any port.
 */
fun parsePublicHttpsUrl(value: String): URI? {
    if (value.length > MAX_URL_LENGTH || !URL_CHARACTERS.matches(value)) return null
    if (!value.startsWith(URL_PREFIX, ignoreCase = true)) return null
    val authority = value.substring(URL_PREFIX.length).takeWhile { it != '/' && it != '?' }
    val (host, port) = AUTHORITY.matchEntire(authority)?.destructured ?: return null
    if (port.isNotEmpty() && port.toInt() !in 1..MAX_PORT) return null
    if (!isPublicDomainName(host)) return null
    return try {
        URI(value).takeIf { it.host != null }
    } catch (error: URISyntaxException) {
        null
    }
}
