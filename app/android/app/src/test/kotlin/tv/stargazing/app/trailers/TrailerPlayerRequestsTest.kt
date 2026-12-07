/*
 * Unit tests of the trailer player's requests (TrailerPlayerRequests.kt): which requests are
 * made by the app, the headers they carry and relay, and the fetching itself, against a local
 * HTTP server standing in for YouTube (the connection opener maps every `https://` URL onto it
 * by path).
 */
package tv.stargazing.app.trailers

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.CookieHandler
import java.net.CookieManager
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.URI
import java.net.URL
import java.util.Collections
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class TrailerPlayerRequestsTest {
    private lateinit var server: HttpServer
    private val received: MutableList<Map<String, String>> = Collections.synchronizedList(mutableListOf())
    private val requests =
        TrailerPlayerRequests { url ->
            URL("http://127.0.0.1:${server.address.port}${url.file}").openConnection() as HttpURLConnection
        }
    private val embed = URI("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1")

    @Before
    fun startServer() {
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.start()
    }

    @After
    fun stopServer() {
        server.stop(0)
        CookieHandler.setDefault(null)
    }

    private fun route(path: String, handler: (HttpExchange) -> Unit) {
        server.createContext(path) { exchange ->
            received += exchange.requestHeaders.mapValues { it.value.joinToString(",") }
            handler(exchange)
            exchange.close()
        }
    }

    private fun respond(exchange: HttpExchange, status: Int, body: String, vararg headers: Pair<String, String>) {
        headers.forEach { (name, value) -> exchange.responseHeaders.add(name, value) }
        val bytes = body.toByteArray()
        exchange.sendResponseHeaders(status, if (bytes.isEmpty()) -1 else bytes.size.toLong())
        exchange.responseBody.write(bytes)
    }

    @Test
    fun makesOnlyThePlayersGetRequests() {
        assertTrue(isTrailerPlayerRequest("GET", embed))
        assertTrue(isTrailerPlayerRequest("GET", URI("https://WWW.YOUTUBE-NOCOOKIE.COM:443/s/player.js")))
        assertFalse(isTrailerPlayerRequest("POST", URI("https://www.youtube-nocookie.com/youtubei/v1/player")))
        val others =
            listOf(
                "http://www.youtube-nocookie.com/embed/x",
                "https://youtube-nocookie.com/embed/x",
                "https://www.youtube.com/embed/x",
                "https://www.youtube-nocookie.com.example.com/embed/x",
                "https://www.youtube-nocookie.com:8443/embed/x",
                "https://user@www.youtube-nocookie.com/embed/x",
                "https://localhost/stream?url=x",
            )
        for (url in others) assertFalse(url, isTrailerPlayerRequest("GET", URI(url)))
    }

    @Test
    fun sendsTheWebsiteAsReferrerAndOnlyTheForwardedHeaders() {
        val headers =
            mapOf(
                "accept" to "text/html",
                "User-Agent" to "WebView",
                "Referer" to "https://localhost/title/movie/550",
                "Cookie" to "a=b",
                "X-Requested-With" to "tv.stargazing.app",
            )
        assertEquals(
            mapOf("User-Agent" to "WebView", "Accept" to "text/html", "Referer" to "https://stargazing.tv/"),
            trailerRequestHeaders(headers, "Default"),
        )
        assertEquals(
            mapOf("User-Agent" to "Default", "Referer" to "https://stargazing.tv/"),
            trailerRequestHeaders(emptyMap(), "Default"),
        )
    }

    @Test
    fun relaysTheAnswerWithoutItsCookies() {
        route("/embed/") {
            respond(
                it,
                200,
                "<!doctype html>",
                "Content-Type" to "text/html; charset=utf-8",
                "Set-Cookie" to "VISITOR_INFO1_LIVE=x",
                "Cache-Control" to "no-cache",
                "Content-Security-Policy" to "script-src 'self'",
            )
        }
        val response = requests.fetch(embed, trailerRequestHeaders(emptyMap(), "WebView"))!!
        assertEquals(200, response.status)
        assertEquals("text/html", response.mimeType)
        assertEquals("utf-8", response.charset)
        assertEquals(
            mapOf("Cache-Control" to "no-cache", "Content-Security-Policy" to "script-src 'self'"),
            response.headers,
        )
        assertEquals("<!doctype html>", response.body.use { String(it.readBytes()) })
        val sent = received.single().mapKeys { it.key.lowercase() }
        assertEquals("https://stargazing.tv/", sent["referer"])
        assertEquals("identity", sent["accept-encoding"])
        assertNull(sent["cookie"])
    }

    @Test
    fun followsRedirectsWithinThePlayersOriginOnly() {
        route("/embed/") { respond(it, 302, "", "Location" to "/embed/moved") }
        route("/embed/moved") { respond(it, 200, "moved", "Content-Type" to "text/html") }
        assertEquals("moved", requests.fetch(embed, emptyMap())!!.body.use { String(it.readBytes()) })

        assertNull(sameOriginRedirect(embed, "https://consent.youtube.com/m?continue=x"))
        assertNull(sameOriginRedirect(embed, "http://www.youtube-nocookie.com/embed/x"))
        assertEquals(URI("https://www.youtube-nocookie.com/a"), sameOriginRedirect(embed, "/a"))
    }

    @Test
    fun leavesToTheWebViewWhatItCantRelay() {
        route("/elsewhere/") { respond(it, 302, "", "Location" to "https://consent.youtube.com/") }
        route("/compressed/") { respond(it, 200, "x", "Content-Encoding" to "gzip") }
        route("/informational/") { respond(it, 204, "") }
        assertNull(requests.fetch(URI("https://www.youtube-nocookie.com/elsewhere/"), emptyMap()))
        assertNull(requests.fetch(URI("https://www.youtube-nocookie.com/compressed/"), emptyMap()))
        assertEquals(204, requests.fetch(URI("https://www.youtube-nocookie.com/informational/"), emptyMap())!!.status)
        server.stop(0)
        assertNull(requests.fetch(embed, emptyMap()))
    }

    @Test
    fun leavesEveryRequestToTheWebViewWhileACookieHandlerIsInstalled() {
        route("/embed/") { respond(it, 200, "x") }
        CookieHandler.setDefault(CookieManager())
        assertNull(requests.fetch(embed, emptyMap()))
        assertTrue(received.isEmpty())
    }
}
