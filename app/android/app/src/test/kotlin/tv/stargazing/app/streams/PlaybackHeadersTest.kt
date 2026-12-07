/*
 * Unit tests of the playback headers (PlaybackHeaders.kt): exactly Origin and Referer, a bare
 * `https:` origin and an `https:` URL that pass the proxy's own URL rules. Their equality with
 * telescope's is checked on the TypeScript side (app/src/lib/platform/android-playback-headers.test.ts).
 */
package tv.stargazing.app.streams

import org.junit.Assert.assertEquals
import org.junit.Test

class PlaybackHeadersTest {
    @Test
    fun holdsOnlyOriginAndReferer() {
        assertEquals(listOf("Origin", "Referer"), PLAYBACK_HEADERS.keys.toList())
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
