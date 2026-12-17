/*
 * Instrumented tests of the system's bars, on a device or emulator (`just android-device-test`):
 * hiding the navigation bar hides it of the activity's window (immersive, transient by swipe),
 * and showing it brings it back, the status bar staying hidden and transient on a swipe. The status bar is the activity's to hide (MainActivity), not
 * this class's. Nothing reaches the network.
 */
package tv.stargazing.app

import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.After
import org.junit.Assert.assertEquals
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
    fun hidesAndShowsTheNavigationBar() {
        val bars = SystemBars()
        scenario.onActivity { activity ->
            bars.hide(activity)
            val insets = activity.window.decorView.rootWindowInsets
            assertFalse("the navigation bar hidden", insets.isVisible(WindowInsetsCompat.Type.navigationBars()))
            bars.show(activity)
            assertTrue(
                "the navigation bar shown",
                activity.window.decorView.rootWindowInsets.isVisible(WindowInsetsCompat.Type.navigationBars())
            )
        }
    }

    @Test
    fun theStatusBarStaysHiddenWhileTheNavigationBarMoves() {
        val bars = SystemBars()
        scenario.onActivity { activity ->
            bars.hide(activity)
            assertFalse(
                "the status bar hidden",
                activity.window.decorView.rootWindowInsets.isVisible(WindowInsetsCompat.Type.statusBars())
            )
            bars.show(activity)
            assertFalse(
                "the status bar still hidden",
                activity.window.decorView.rootWindowInsets.isVisible(WindowInsetsCompat.Type.statusBars())
            )
            assertEquals(
                "a swipe still shows it only for a moment",
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE,
                WindowCompat.getInsetsController(activity.window, activity.window.decorView).systemBarsBehavior
            )
        }
    }
}
