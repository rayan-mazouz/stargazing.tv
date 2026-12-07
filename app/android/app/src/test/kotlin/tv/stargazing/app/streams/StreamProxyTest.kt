/*
 * Unit tests of the stream proxy's fetching (StreamProxy.kt), against a local HTTP server that
 * stands in for the stream hosts: the connection opener maps every `https://` URL onto it by
 * path. They check the headers sent, the headers passed through, redirects, failures, cookies
 * and streaming.
 */
package tv.stargazing.app.streams

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.CookieHandler
import java.net.CookieManager
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.URI
import java.net.URL
import java.io.IOException
import java.util.Collections
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test

class StreamProxyTest {
    private lateinit var server: HttpServer
    private val opened: MutableList<String> = Collections.synchronizedList(mutableListOf())
    private val received: MutableList<Map<String, String>> = Collections.synchronizedList(mutableListOf())

    /** Opens `https://<host>/<path>` as `http://127.0.0.1:<port>/<path>`, and records the URL asked for. */
    private val proxy =
        StreamProxy { url ->
            opened += url.toString()
            URL("http://127.0.0.1:${server.address.port}${url.file}").openConnection() as HttpURLConnection
        }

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

    private fun respond(exchange: HttpExchange, status: Int, body: ByteArray, vararg headers: Pair<String, String>) {
        headers.forEach { (name, value) -> exchange.responseHeaders.add(name, value) }
        exchange.sendResponseHeaders(status, if (body.isEmpty()) -1 else body.size.toLong())
        exchange.responseBody.write(body)
    }

    private fun request(path: String, headers: Map<String, String> = emptyMap()) =
        StreamProxyRequest.Accepted(URI("https://cdn.example.com$path"), headers)

    @Test
    fun sendsOnlyTheAcceptedHeaders() {
        route("/a.m3u8") { respond(it, 200, "#EXTM3U".toByteArray()) }
        val headers = mapOf("Origin" to "https://cinejoy.pk", "Referer" to "https://cinejoy.pk/", "Range" to "bytes=0-")
        proxy.fetch(request("/a.m3u8", headers)).body.use { it.readBytes() }
        val sent = received.single().mapKeys { it.key.lowercase() }
        assertEquals("https://cinejoy.pk", sent["origin"])
        assertEquals("https://cinejoy.pk/", sent["referer"])
        assertEquals("bytes=0-", sent["range"])
        assertEquals("identity", sent["accept-encoding"])
        assertNull(sent["cookie"])
        assertNull(sent["authorization"])
    }

    @Test
    fun streamsTheBodyAndPassesThroughOnlyTheListedHeaders() {
        val segment = ByteArray(256 * 1024) { it.toByte() }
        route("/segment.ts") {
            respond(
                it,
                206,
                segment,
                "Content-Type" to "Video/MP2T; charset=\"binary\"",
                "Content-Range" to "bytes 0-262143/1000000",
                "Accept-Ranges" to "bytes",
                "Set-Cookie" to "tracking=1",
                "Access-Control-Allow-Origin" to "*",
                "Content-Security-Policy" to "default-src *",
                "X-Custom" to "1",
            )
        }
        val response = proxy.fetch(request("/segment.ts"))
        assertEquals(206, response.status)
        assertEquals("Partial Content", response.reasonPhrase)
        assertEquals("video/mp2t", response.mimeType)
        assertEquals("binary", response.charset)
        assertEquals(
            mapOf("Content-Length" to "262144", "Content-Range" to "bytes 0-262143/1000000", "Accept-Ranges" to "bytes"),
            response.headers,
        )
        assertEquals(segment.toList(), response.body.use { it.readBytes() }.toList())
    }

    @Test
    fun dropsInvalidHeaderValues() {
        route("/a.ts") {
            respond(it, 200, "x".toByteArray(), "Content-Type" to "not a type", "Content-Range" to "items 1-2/3", "Accept-Ranges" to "pages")
        }
        val response = proxy.fetch(request("/a.ts"))
        assertNull(response.mimeType)
        assertEquals(mapOf("Content-Length" to "1"), response.headers)
    }

    @Test
    fun passesThroughErrorStatusesWithTheirBody() {
        route("/missing.ts") { respond(it, 404, "gone".toByteArray(), "Content-Type" to "text/plain") }
        val response = proxy.fetch(request("/missing.ts"))
        assertEquals(404, response.status)
        assertEquals("Not Found", response.reasonPhrase)
        assertEquals("gone", response.body.use { it.readBytes().decodeToString() })
    }

    @Test
    fun followsRedirectsToPublicHttpsUrls() {
        route("/start.m3u8") { respond(it, 302, ByteArray(0), "Location" to "https://edge.example.net/next.m3u8") }
        route("/next.m3u8") { respond(it, 301, ByteArray(0), "Location" to "/final.m3u8") }
        route("/final.m3u8") { respond(it, 200, "#EXTM3U".toByteArray()) }
        val response = proxy.fetch(request("/start.m3u8", mapOf("Origin" to "https://cinejoy.pk")))
        assertEquals(200, response.status)
        assertEquals("#EXTM3U", response.body.use { it.readBytes().decodeToString() })
        assertEquals(
            listOf("https://cdn.example.com/start.m3u8", "https://edge.example.net/next.m3u8", "https://edge.example.net/final.m3u8"),
            opened,
        )
        assertEquals(listOf("https://cinejoy.pk"), received.map { it["Origin"] }.distinct())
    }

    @Test
    fun refusesRedirectsTheRulesRefuse() {
        val targets =
            listOf(
                "http://edge.example.net/a.ts",
                "https://127.0.0.1/a.ts",
                "https://localhost/stream",
                "file:///etc/hosts",
                "https://a b",
                "https:a.ts",
                "/a b.ts",
                "/ü.ts",
                "//edge.example.net:70000/a.ts",
            )
        var target = ""
        route("/a.ts") { respond(it, 302, ByteArray(0), "Location" to target) }
        for (refused in targets) {
            target = refused
            opened.clear()
            assertEquals(refused, 502, proxy.fetch(request("/a.ts")).status)
            assertEquals(refused, 1, opened.size)
        }
    }

    @Test
    fun resolvesRedirectsAsRfc3986Does() {
        val from = URI("https://cdn.example.com/hls/master.m3u8?t=1")
        val resolved =
            mapOf(
                "?t=2" to "https://cdn.example.com/hls/master.m3u8?t=2",
                "next.m3u8" to "https://cdn.example.com/hls/next.m3u8",
                "../moved/a.m3u8" to "https://cdn.example.com/moved/a.m3u8",
                "/a.m3u8" to "https://cdn.example.com/a.m3u8",
                "//edge.example.net/a.m3u8" to "https://edge.example.net/a.m3u8",
                "https://edge.example.net/a.m3u8" to "https://edge.example.net/a.m3u8",
            )
        for ((location, target) in resolved) assertEquals(location, URI(target), resolveRedirect(from, location))
        assertNull(resolveRedirect(from, ""))
        assertNull(resolveRedirect(from, "  "))
    }

    @Test
    fun answers502ForA3xxThatIsNotARedirect() {
        for (status in listOf(300, 304, 305)) {
            route("/s$status.ts") { respond(it, status, ByteArray(0), "Location" to "https://edge.example.net/a.ts") }
            opened.clear()
            assertEquals(status.toString(), 502, proxy.fetch(request("/s$status.ts")).status)
            assertEquals(1, opened.size)
        }
    }

    @Test
    fun givesUpAfterTooManyRedirects() {
        route("/loop.ts") { respond(it, 302, ByteArray(0), "Location" to "/loop.ts") }
        assertEquals(502, proxy.fetch(request("/loop.ts")).status)
        assertEquals(MAX_REDIRECTS + 1, opened.size)
    }

    @Test
    fun refusesTheWholeFileInAnswerToARangeFromALaterByte() {
        route("/a.ts") { respond(it, 200, ByteArray(100)) }
        assertEquals(502, proxy.fetch(request("/a.ts", mapOf("Range" to "bytes=10-19"))).status)
    }

    @Test
    fun passesTheWholeFileInAnswerToARangeFromTheFirstByte() {
        route("/a.ts") { respond(it, 200, ByteArray(100)) }
        val response = proxy.fetch(request("/a.ts", mapOf("Range" to "bytes=0-9")))
        assertEquals(200, response.status)
        assertEquals(100, response.body.use { it.readBytes().size })
    }

    @Test
    fun refusesCompressedBodies() {
        route("/a.m3u8") { respond(it, 200, "x".toByteArray(), "Content-Encoding" to "gzip") }
        assertEquals(502, proxy.fetch(request("/a.m3u8")).status)
    }

    @Test
    fun answers504WhenTheStatusDoesNotArriveInTime() {
        FakeStreamHost().use { host ->
            host.answer(FakeStreamHost.Answer.Respond(302, listOf("Location" to "/silent.ts")))
            host.answer(FakeStreamHost.Answer.Silent)
            val impatient = StreamProxy(responseTimeoutMs = 200, openConnection = host::connection)
            assertEquals(504, impatient.fetch(request("/moved.ts")).status)
            assertEquals(2, host.requests.size)
        }
    }

    @Test
    fun failsABodyThatStopsArriving() {
        FakeStreamHost().use { host ->
            val start = FakeStreamHost.Answer.Respond(200, listOf("Content-Length" to "100"), ByteArray(10), complete = false)
            host.answer(start)
            val response = StreamProxy(bodyIdleTimeoutMs = 200, openConnection = host::connection).fetch(request("/stalled.ts"))
            assertEquals(200, response.status)
            response.body.use { body ->
                assertEquals(10, body.readNBytes(10).size)
                assertThrows(IOException::class.java) { body.read() }
            }
        }
    }

    @Test
    fun answers502WhenTheHostIsUnreachable() {
        server.stop(0)
        assertEquals(502, proxy.fetch(request("/a.ts")).status)
    }

    @Test
    fun refusesToConnectWhileACookieHandlerIsInstalled() {
        route("/a.ts") { respond(it, 200, "x".toByteArray()) }
        CookieHandler.setDefault(CookieManager())
        assertEquals(500, proxy.fetch(request("/a.ts")).status)
        assertEquals(emptyList<String>(), opened)
    }

    @Test
    fun answersEmptyResponsesWithAReasonPhrase() {
        val response = emptyResponse(418)
        assertEquals("Status 418", response.reasonPhrase)
        assertFalse(response.body.read() >= 0)
    }
}
