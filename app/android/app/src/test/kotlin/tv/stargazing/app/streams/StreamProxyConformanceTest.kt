/*
 * Runs every conformance case of packages/stream-proxy/conformance.json against the Android stream
 * proxy: the page's request through parseStreamProxyRequest, then StreamProxy.fetch against a
 * local socket that behaves as each of the case's hosts in turn (FakeStreamHost); the one POST
 * through what our plugin runs instead, parseStreamPostRequest and StreamProxy.post. The desktop
 * proxy runs the same cases. A case whose host never answers, or stalls in a body, runs with that
 * timeout shortened, so it ends in seconds whatever the machine's load.
 */
package tv.stargazing.app.streams

import java.io.IOException
import java.net.HttpURLConnection
import java.net.ServerSocket
import java.net.URI
import java.net.URL
import java.net.URLEncoder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized

@RunWith(Parameterized::class)
class StreamProxyConformanceTest(
    private val name: String,
    private val case: Map<String, Any?>,
) {
    companion object {
        /** Headers the JVM's HttpURLConnection sends on its own, which the proxy doesn't choose. */
        private val TRANSPORT_HEADERS =
            setOf("host", "user-agent", "accept", "connection", "cache-control", "pragma", "content-length")

        /** The shortened timeouts, long enough for any answer on a local socket. */
        private const val SHORT_TIMEOUT_MS = 2_000

        @JvmStatic
        @Parameterized.Parameters(name = "{0}")
        fun cases(): List<Array<Any>> =
            jsonArray(readRepositoryJson("packages/stream-proxy/conformance.json")).map {
                val case = jsonObject(it)
                arrayOf(jsonString(case["name"]), case)
            }
    }

    private val request = jsonObject(case["request"])
    private val hosts = case["hosts"]?.let { jsonArray(it).map(::jsonObject) } ?: emptyList()
    private val expect = jsonObject(case["expect"])

    /** The header set the request names, `cinejoy` unless the case says. */
    private val headerSet = request["headerSet"]?.let(::jsonString) ?: "cinejoy"

    /** The request's method, `GET` unless the case says. */
    private val method = request["method"]?.let(::jsonString) ?: STREAM_PROXY_METHOD

    /** The page's body, the one POST's. */
    private val body = request["body"]?.let(::jsonString)

    /** [value] encoded as the page's encodeURIComponent writes it. */
    private fun encoded(value: String): String = URLEncoder.encode(value, Charsets.UTF_8).replace("+", "%20")

    @Test
    fun conforms() {
        val status = jsonInt(expect["status"])
        val asked = expect["asked"]?.let { jsonArray(it).map { url -> URI(jsonString(url)) } } ?: emptyList()
        if (method == STREAM_POST_METHOD) return conformsAsPost(status, asked)
        val query = request["url"]?.let { "url=${encoded(jsonString(it))}&headers=${encoded(headerSet)}" }
            ?: request["query"]?.let(::jsonString)
        val parsed =
            parseStreamProxyRequest(
                method,
                query,
                request["headers"]?.let(::jsonStrings) ?: emptyMap(),
            )
        when (parsed) {
            is StreamProxyRequest.Refused -> {
                assertEquals(name, status, parsed.status)
                assertEquals(name, emptyList<URI>(), asked)
            }
            is StreamProxyRequest.Accepted -> FakeStreamHost().use { host -> fetch(host, status, asked) { it.fetch(parsed) } }
        }
    }

    /** Runs the case's POST as our plugin does, the WebView never handing over its body. */
    private fun conformsAsPost(status: Int, asked: List<URI>) {
        when (val parsed = parseStreamPostRequest(request["url"]?.let(::jsonString), headerSet, body)) {
            is StreamPostRequest.Refused -> {
                assertEquals(name, status, parsed.status)
                assertEquals(name, emptyList<URI>(), asked)
            }
            is StreamPostRequest.Accepted -> FakeStreamHost().use { host -> fetch(host, status, asked) { it.post(parsed) } }
        }
    }

    private fun fetch(host: FakeStreamHost, status: Int, asked: List<URI>, send: (StreamProxy) -> ProxyResponse) {
        val opened = mutableListOf<URI>()
        val unreachable = ServerSocket(0).use { it.localPort }
        hosts.filter { jsonString(it["kind"]) != "unreachable" }.forEach { host.answer(answerOf(it)) }
        val openConnection = { url: URL ->
            val behaviour = hosts.getOrNull(opened.size)?.let { jsonString(it["kind"]) }
            opened += url.toURI()
            if (behaviour == "unreachable") {
                URL("http://127.0.0.1:$unreachable${url.file}").openConnection() as HttpURLConnection
            } else {
                host.connection(url)
            }
        }
        val kinds = hosts.map { jsonString(it["kind"]) }
        val proxy =
            StreamProxy(
                responseTimeoutMs = if ("silent" in kinds) SHORT_TIMEOUT_MS else RESPONSE_TIMEOUT_MS,
                bodyIdleTimeoutMs = if ("stalledBody" in kinds) SHORT_TIMEOUT_MS else BODY_IDLE_TIMEOUT_MS,
                openConnection = openConnection,
            )
        val response = send(proxy)

        assertEquals(name, status, response.status)
        assertEquals(name, asked, opened)
        val sent = sentHeaders(expect["range"]?.let(::jsonString))
        for (received in host.requests) assertEquals(name, sent, received.filterKeys { it !in TRANSPORT_HEADERS })
        for (received in host.methods) assertEquals(name, method, received)
        for (received in host.bodies) assertEquals(name, body ?: "", received)
        val expectedPassed = expect["passed"]?.let(::jsonStrings) ?: emptyMap()
        assertEquals(name, expectedPassed, passedHeaders(response))
        response.body.use { body ->
            when {
                expect["bodyFails"]?.let(::jsonBoolean) == true -> assertThrows(name, IOException::class.java) { body.readBytes() }
                expect["body"] != null -> assertEquals(name, jsonString(expect["body"]), body.readBytes().toString(Charsets.ISO_8859_1))
            }
        }
    }

    /**
     * The headers every request to a host carries (names lowercased): the playback headers of the
     * case's set, with [range] if any, and the POST's Content-Type.
     */
    private fun sentHeaders(range: String?): Map<String, String> {
        val playback = PLAYBACK_HEADERS[headerSet] ?: error("a case asking a host names an unknown set: $headerSet")
        val contentType = ("Content-Type" to STREAM_POST_CONTENT_TYPE).takeIf { method == STREAM_POST_METHOD }
        val headers =
            playback + ("Accept-Encoding" to ENCODING) + listOfNotNull(range?.let { RANGE_HEADER to it }, contentType)
        return headers.mapKeys { it.key.lowercase() }
    }

    /** The headers the WebView gets, Content-Type rebuilt from its media type and charset. */
    private fun passedHeaders(response: ProxyResponse): Map<String, String> {
        val contentType = response.mimeType?.let { type -> response.charset?.let { "$type; charset=$it" } ?: type }
        return response.headers + listOfNotNull(contentType?.let { "Content-Type" to it })
    }

    private fun answerOf(host: Map<String, Any?>): FakeStreamHost.Answer =
        when (val kind = jsonString(host["kind"])) {
            "silent" -> FakeStreamHost.Answer.Silent
            "answer", "stalledBody" ->
                FakeStreamHost.Answer.Respond(
                    status = jsonInt(host["status"]),
                    headers = host["headers"]?.let(::jsonStrings)?.toList() ?: emptyList(),
                    body = host["body"]?.let(::jsonString)?.toByteArray(Charsets.ISO_8859_1) ?: ByteArray(0),
                    complete = kind == "answer",
                )
            else -> error("unknown host behaviour $kind")
        }
}
