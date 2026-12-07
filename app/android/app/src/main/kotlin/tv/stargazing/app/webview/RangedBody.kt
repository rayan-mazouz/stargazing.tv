/*
 * Adapts the stream proxy's bodies to how the WebView reads an intercepted response. When the
 * page's request carries a Range header, the WebView assumes the body is the whole file: it sizes
 * it with available(), refuses the range if it lies beyond, and skips the range's first bytes
 * itself (Chromium's InputStreamReader; Capacitor's own local server relies on it). The proxy
 * forwards the range to the host instead, so the body already starts at the range's first byte:
 * this wrapper makes the WebView's skip over those bytes virtual and reports no available size,
 * so the host's partial body reaches the page unchanged. If a WebView stops skipping, nothing
 * changes: the body is read as it is.
 */
package tv.stargazing.app.webview

import java.io.FilterInputStream
import java.io.InputStream

private val RANGE_START = Regex("bytes=(\\d+)-\\d*")

/** The first byte a Range header asks for, or 0 when it asks for none (a suffix range, no range). */
fun rangeStart(range: String?): Long =
    range?.let { RANGE_START.matchEntire(it.trim()) }?.groupValues?.get(1)?.toLongOrNull() ?: 0

/** [body], with its first [virtualSkip] skipped bytes skipped without consuming anything. */
class RangedBody(body: InputStream, private var virtualSkip: Long) : FilterInputStream(body) {
    /** No size: the WebView would otherwise check the range against the bytes buffered so far. */
    override fun available(): Int = 0

    override fun skip(count: Long): Long {
        if (virtualSkip <= 0 || count <= 0) return super.skip(count)
        val skipped = minOf(count, virtualSkip)
        virtualSkip -= skipped
        return skipped
    }
}
