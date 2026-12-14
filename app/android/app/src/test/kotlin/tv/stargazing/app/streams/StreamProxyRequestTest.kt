/*
 * Unit tests of the stream proxy's request rules (StreamProxyRequest.kt): the method, the query
 * parameters, and the only headers it sends upstream.
 */
package tv.stargazing.app.streams

import java.net.URI
import org.junit.Assert.assertEquals
import org.junit.Test

class StreamProxyRequestTest {
    private val stream = "https%3A%2F%2Fcdn.example.com%2Fhls%2Findex.m3u8%3Ft%3D1"

    private val cinejoy = "url=$stream&headers=cinejoy"

    private fun accepted(query: String, headers: Map<String, String> = emptyMap()) =
        parseStreamProxyRequest("GET", query, headers) as StreamProxyRequest.Accepted

    @Test
    fun acceptsAStreamUrlAndSendsThePlaybackHeadersOfItsSet() {
        val request = accepted(cinejoy)
        assertEquals(URI("https://cdn.example.com/hls/index.m3u8?t=1"), request.url)
        assertEquals(mapOf("Origin" to "https://cinejoy.pk", "Referer" to "https://cinejoy.pk/"), request.headers)
        val megaplay = accepted("headers=megaplay&url=$stream")
        assertEquals(
            mapOf(
                "Origin" to "https://megaplay.buzz",
                "Referer" to "https://megaplay.buzz/",
                "X-Requested-With" to "XMLHttpRequest",
            ),
            megaplay.headers,
        )
    }

    @Test
    fun skipsEmptyQueryPairs() {
        for (query in listOf("$cinejoy&", "&$cinejoy", "&&url=$stream&&headers=cinejoy&&")) {
            assertEquals(query, URI("https://cdn.example.com/hls/index.m3u8?t=1"), accepted(query).url)
        }
    }

    @Test
    fun forwardsASingleByteRangeAndDropsEveryOtherHeader() {
        val headers =
            mapOf(
                "range" to "bytes=0-1023",
                "Cookie" to "session=1",
                "Authorization" to "Bearer x",
                "User-Agent" to "WebView",
                "Origin" to "https://localhost",
                "Referer" to "https://localhost/",
                "X-Requested-With" to "tv.stargazing.app",
            )
        assertEquals(PLAYBACK_HEADERS.getValue("cinejoy") + ("Range" to "bytes=0-1023"), accepted(cinejoy, headers).headers)
    }

    @Test
    fun acceptsTheThreeFormsOfAByteRange() {
        for (range in listOf("bytes=0-499", "bytes=500-", "bytes=-500", "bytes=7-7", "bytes=999999999999999-")) {
            assertEquals(range, accepted(cinejoy, mapOf("Range" to range)).headers["Range"])
        }
    }

    @Test
    fun forwardsARangeWithoutItsSurroundingWhitespace() {
        assertEquals("bytes=0-9", accepted(cinejoy, mapOf("Range" to " bytes=0-9\t")).headers["Range"])
    }

    @Test
    fun refusesOtherMethods() {
        for (method in listOf("POST", "HEAD", "PUT", "DELETE", "OPTIONS", "get")) {
            assertEquals(method, StreamProxyRequest.Refused(405), parseStreamProxyRequest(method, cinejoy, emptyMap()))
        }
    }

    @Test
    fun refusesInvalidQueries() {
        val refused =
            listOf(
                null,
                "",
                "&",
                "url=",
                "origin=https%3A%2F%2Fcinejoy.pk",
                "url=$stream&url=$stream",
                "url=$stream&cookie=1",
                "url=$stream&headers=%7B%7D",
                "url=$stream",
                "url=$stream&headers=",
                "url=$stream&headers=other",
                "url=$stream&headers=Cinejoy",
                "url=$stream&headers=cinejoy&headers=cinejoy",
                "headers=cinejoy",
                "url=$stream&headers=cinejoy&cookie=1",
                "url=%E0%A4%A",
                "url=http%3A%2F%2Fcdn.example.com%2Fa.m3u8",
                "url=https%3A%2F%2F127.0.0.1%2Fa.m3u8",
                "url=https%3A%2F%2Flocalhost%2Fstream",
                "url=$stream&origin=https%3A%2F%2Fcinejoy.pk",
                "url=$stream&referer=https%3A%2F%2Fcinejoy.pk%2F",
                "url=https%3A%2F%2Fuser%3Apass%40cdn.example.com%2Fa.m3u8",
                "url=https%3A%2F%2Fcdn.example.com%2Fa.m3u8%0D%0AX-Injected%3A%201",
            )
        for (query in refused) {
            assertEquals(query, StreamProxyRequest.Refused(400), parseStreamProxyRequest("GET", query, emptyMap()))
        }
    }

    @Test
    fun refusesInvalidRanges() {
        val refused =
            listOf(
                "bytes=",
                "bytes=-",
                "bytes=10-5",
                "bytes=0-1,5-9",
                "items=0-1",
                "bytes=a-b",
                "bytes=0-1\r\nX: 1",
                "bytes=1000000000000000-",
                "bytes=-1000000000000000",
            )
        for (range in refused) {
            assertEquals(range, StreamProxyRequest.Refused(400), parseStreamProxyRequest("GET", cinejoy, mapOf("Range" to range)))
        }
    }
}
