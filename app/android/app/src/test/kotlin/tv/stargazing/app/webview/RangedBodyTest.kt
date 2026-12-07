/*
 * Unit tests of the body adapter for ranged requests (RangedBody.kt): the WebView's skip over the
 * range's first bytes consumes nothing, and no size is ever reported.
 */
package tv.stargazing.app.webview

import java.io.ByteArrayInputStream
import org.junit.Assert.assertEquals
import org.junit.Test

class RangedBodyTest {
    private fun body() = ByteArrayInputStream(ByteArray(10) { (10 + it).toByte() })

    @Test
    fun skipsTheRangeStartVirtually() {
        val ranged = RangedBody(body(), 10)
        assertEquals(0, ranged.available())
        assertEquals(6, ranged.skip(6))
        assertEquals(4, ranged.skip(8))
        assertEquals(listOf<Byte>(10, 11, 12, 13, 14, 15, 16, 17, 18, 19), ranged.readBytes().toList())
    }

    @Test
    fun skipsForRealOnceTheRangeStartIsPassed() {
        val ranged = RangedBody(body(), 2)
        assertEquals(2, ranged.skip(2))
        assertEquals(3, ranged.skip(3))
        assertEquals(13, ranged.read())
    }

    @Test
    fun leavesBodiesWithoutARangeAlone() {
        val plain = RangedBody(body(), 0)
        assertEquals(0, plain.available())
        assertEquals(4, plain.skip(4))
        assertEquals(14, plain.read())
    }

    @Test
    fun readsTheRangeStart() {
        assertEquals(500, rangeStart("bytes=500-999"))
        assertEquals(500, rangeStart("bytes=500-"))
        assertEquals(0, rangeStart("bytes=-500"))
        assertEquals(0, rangeStart("bytes=0-1,5-9"))
        assertEquals(0, rangeStart(null))
    }
}
