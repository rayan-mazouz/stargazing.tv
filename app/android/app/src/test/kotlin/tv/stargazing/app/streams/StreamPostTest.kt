/*
 * Unit tests of the stream proxy's one POST (StreamPost.kt and StreamProxy.post) at the bounds the
 * conformance cases leave out: the longest token and body, and the longest answer, against a local
 * socket standing in for Moviez's API (FakeStreamHost).
 */
package tv.stargazing.app.streams

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StreamPostTest {
    /** A body holding a token of [length] characters. */
    private fun tokenBody(length: Int): String = "{\"t\":\"${"a".repeat(length)}\"}"

    private fun accepted(body: String = tokenBody(8)): StreamPostRequest.Accepted =
        parseStreamPostRequest(STREAM_POST_URL, STREAM_POST_HEADER_SET, body) as? StreamPostRequest.Accepted
            ?: error("the POST was refused")

    @Test
    fun acceptsTheLongestToken() {
        val request = accepted(tokenBody(2048))
        assertEquals(STREAM_POST_URL, request.url.toString())
        assertEquals(PLAYBACK_HEADERS.getValue("moviez") + ("Content-Type" to "application/json"), request.headers)
        assertArrayEquals(tokenBody(2048).toByteArray(), request.body)
    }

    @Test
    fun refusesALongerTokenOrBody() {
        assertEquals(StreamPostRequest.Refused(400), parseStreamPostRequest(STREAM_POST_URL, STREAM_POST_HEADER_SET, tokenBody(2049)))
        val oversize = tokenBody(MAX_STREAM_POST_BODY_BYTES)
        assertEquals(StreamPostRequest.Refused(400), parseStreamPostRequest(STREAM_POST_URL, STREAM_POST_HEADER_SET, oversize))
    }

    @Test
    fun refusesWhatThePageLeftOut() {
        val body = tokenBody(8)
        assertEquals(StreamPostRequest.Refused(400), parseStreamPostRequest(null, STREAM_POST_HEADER_SET, body))
        assertEquals(StreamPostRequest.Refused(400), parseStreamPostRequest(STREAM_POST_URL, null, body))
        assertEquals(StreamPostRequest.Refused(400), parseStreamPostRequest(STREAM_POST_URL, STREAM_POST_HEADER_SET, null))
    }

    @Test
    fun passesBackAnAnswerAsLongAsItsCapWhole() {
        val longest = ByteArray(MAX_STREAM_POST_RESPONSE_BYTES) { 'x'.code.toByte() }
        FakeStreamHost().use { host ->
            host.answer(FakeStreamHost.Answer.Respond(200, listOf("Content-Type" to "application/json"), longest))
            val response = StreamProxy(openConnection = host::connection).post(accepted())
            assertEquals(200, response.status)
            assertEquals("application/json", response.mimeType)
            assertEquals(emptyMap<String, String>(), response.headers)
            assertArrayEquals(longest, response.body.readBytes())
        }
    }

    @Test
    fun answers502ForALongerAnswer() {
        FakeStreamHost().use { host ->
            host.answer(FakeStreamHost.Answer.Respond(200, body = ByteArray(MAX_STREAM_POST_RESPONSE_BYTES + 1)))
            val response = StreamProxy(openConnection = host::connection).post(accepted())
            assertEquals(502, response.status)
            assertEquals(0, response.body.readBytes().size)
        }
    }

    @Test
    fun answers502ForAnAnswerThatStalls() {
        FakeStreamHost().use { host ->
            host.answer(FakeStreamHost.Answer.Respond(200, body = "{".toByteArray(), complete = false))
            val response = StreamProxy(bodyIdleTimeoutMs = 500, openConnection = host::connection).post(accepted())
            assertEquals(502, response.status)
        }
    }

    @Test
    fun neverFollowsARedirect() {
        FakeStreamHost().use { host ->
            host.answer(FakeStreamHost.Answer.Respond(307, listOf("Location" to STREAM_POST_URL)))
            host.answer(FakeStreamHost.Answer.Respond(200))
            val response = StreamProxy(openConnection = host::connection).post(accepted())
            assertEquals(502, response.status)
            assertEquals(listOf("POST"), host.methods)
        }
    }

    @Test
    fun sendsTheBodyWithItsLength() {
        FakeStreamHost().use { host ->
            host.answer(FakeStreamHost.Answer.Respond(200, body = "{}".toByteArray()))
            StreamProxy(openConnection = host::connection).post(accepted(tokenBody(3)))
            assertEquals(listOf(tokenBody(3)), host.bodies)
            assertTrue(host.requests.single()["content-length"] == tokenBody(3).length.toString())
        }
    }
}
