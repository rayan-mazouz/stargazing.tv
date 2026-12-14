/*
 * Unit tests of the playback header sets (PlaybackHeaders.kt): telescope's, read from the file the
 * stream proxy's rules name (packages/stream-proxy/rules.json), each a bare `https:` origin and an
 * `https:` URL that pass the proxy's own URL rules.
 */
package tv.stargazing.app.streams

import org.junit.Assert.assertEquals
import org.junit.Test

class PlaybackHeadersTest {
    @Test
    fun holdsTelescopesPlaybackHeaderSets() {
        val rules = jsonObject(readRepositoryJson("packages/stream-proxy/rules.json"))
        val telescope = jsonObject(readRepositoryJson(jsonString(rules["playbackHeaders"])))
        assertEquals(telescope.keys.toList(), PLAYBACK_HEADERS.keys.toList())
        for ((name, set) in telescope) {
            assertEquals(name, jsonStrings(set).toList(), PLAYBACK_HEADERS.getValue(name).toList())
        }
    }

    @Test
    fun holdsBareHttpsOrigins() {
        for ((name, headers) in PLAYBACK_HEADERS) {
            val origin = parsePublicHttpsUrl(headers.getValue("Origin"))
            assertEquals(name, "", origin?.rawPath)
            assertEquals(name, null, origin?.rawQuery)
        }
    }

    @Test
    fun holdsHttpsReferers() {
        for ((name, headers) in PLAYBACK_HEADERS) {
            val referer = headers.getValue("Referer")
            assertEquals(name, referer, parsePublicHttpsUrl(referer)?.toASCIIString())
        }
    }
}
