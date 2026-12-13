/*
 * Unit tests of the screen's requested orientation (ScreenOrientation.kt): the two states the app
 * asks for, and the refusal of any other name. The numbers are the platform's own
 * (`ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE` is 6, `SCREEN_ORIENTATION_UNSPECIFIED` -1),
 * written out rather than read from the class the code under test reads.
 */
package tv.stargazing.app.screenorientation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ScreenOrientationTest {
    @Test
    fun holdsTheScreenSideways() {
        assertEquals(6, requestedOrientation("landscape"))
    }

    @Test
    fun letsTheScreenFollowThePhone() {
        assertEquals(-1, requestedOrientation("unspecified"))
    }

    @Test
    fun refusesAnUnknownName() {
        assertNull(requestedOrientation("portrait"))
    }
}
