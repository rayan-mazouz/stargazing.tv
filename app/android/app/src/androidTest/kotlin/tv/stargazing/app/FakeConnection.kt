/*
 * A connection that answers with a fixed status, headers and body, without the network: it
 * stands in for a stream host in the instrumented tests.
 */
package tv.stargazing.app

import java.io.ByteArrayInputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

class FakeConnection(
    url: URL,
    private val status: Int,
    private val body: ByteArray,
    private val headers: Map<String, String>,
) : HttpURLConnection(url) {
    override fun connect() {
        connected = true
    }

    override fun getResponseCode(): Int = status

    override fun getHeaderField(name: String): String? =
        if (name.equals("Content-Length", ignoreCase = true)) body.size.toString() else headers[name]

    override fun getContentEncoding(): String? = null

    override fun getInputStream(): InputStream = ByteArrayInputStream(body)

    override fun getErrorStream(): InputStream = ByteArrayInputStream(body)

    override fun disconnect() {}

    override fun usingProxy(): Boolean = false
}
