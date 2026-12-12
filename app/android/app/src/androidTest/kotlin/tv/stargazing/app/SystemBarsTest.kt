/*
 * Instrumented tests of the system's bars, on a device or emulator (`just android-device-test`):
 * hiding them hides the status and navigation bars of the activity's window (immersive, transient
 * by swipe), and showing them brings both back. Nothing reaches the network.
 */
package tv.stargazing.app

import androidx.core.view.WindowInsetsCompat
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import tv.stargazing.app.systembars.SystemBars

@RunWith(AndroidJUnit4::class)
class SystemBarsTest {
    private lateinit var scenario: ActivityScenario<MainActivity>

    @Before
    fun launch() {
        scenario = ActivityScenario.launch(MainActivity::class.java)
    }

    @After
    fun close() {
        scenario.close()
    }

    @Test
    fun hidesAndShowsTheBars() {
        val bars = SystemBars()
        scenario.onActivity { activity ->
            bars.hide(activity)
            val insets = activity.window.decorView.rootWindowInsets
            val types = WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.navigationBars()
            assertFalse("the bars hidden", insets.isVisible(types))
            bars.show(activity)
            assertTrue("the bars shown", activity.window.decorView.rootWindowInsets.isVisible(types))
        }
    }
}
