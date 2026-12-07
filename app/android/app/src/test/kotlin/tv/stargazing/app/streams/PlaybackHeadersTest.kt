/*
 * Unit tests of the playback headers (PlaybackHeaders.kt): telescope's, read from the file the
 * stream proxy's rules name (packages/stream-proxy/rules.json), a bare `https:` origin and an
 * `https:` URL that pass the proxy's own URL rules.
 */
package tv.stargazing.app.streams

import org.junit.Assert.assertEquals
import org.junit.Test

class PlaybackHeadersTest {
    @Test
    fun holdsTelescopesPlaybackHeaders() {
        val rules = jsonObject(readRepositoryJson("packages/stream-proxy/rules.json"))
        val telescope = jsonStrings(readRepositoryJson(jsonString(rules["playbackHeaders"])))
        assertEquals(telescope.toList(), PLAYBACK_HEADERS.toList())
    }

    @Test
    fun holdsABareHttpsOrigin() {
        val origin = parsePublicHttpsUrl(PLAYBACK_HEADERS.getValue("Origin"))
        assertEquals("", origin?.rawPath)
        assertEquals(null, origin?.rawQuery)
    }

    @Test
    fun holdsAnHttpsReferer() {
        val referer = PLAYBACK_HEADERS.getValue("Referer")
        assertEquals(referer, parsePublicHttpsUrl(referer)?.toASCIIString())
    }
}
