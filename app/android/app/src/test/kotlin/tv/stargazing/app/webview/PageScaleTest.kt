/*
 * Unit tests of the page's scale (PageScale.kt): a zoom the WebView took is undone, its own scale
 * left alone.
 */
package tv.stargazing.app.webview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PageScaleTest {
    @Test
    fun undoesAZoom() {
        // 2.625 × 1.5692822, as a phone's WebView stood after coming back from picture-in-picture.
        assertEquals(1 / 1.5692822f, zoomToPageScale(4.119366f, 2.625f) ?: 0f, 0.00001f)
        assertEquals(1.25f, zoomToPageScale(2.1f, 2.625f) ?: 0f, 0.00001f)
    }

    @Test
    fun leavesThePagesOwnScale() {
        assertNull(zoomToPageScale(2.625f, 2.625f))
        assertNull(zoomToPageScale(2.627f, 2.625f))
        assertNull(zoomToPageScale(0f, 2.625f))
    }

    @Test
    fun keepsWithinWhatZoomByTakes() {
        assertEquals(100f, zoomToPageScale(0.01f, 2.625f) ?: 0f, 0f)
    }
}
