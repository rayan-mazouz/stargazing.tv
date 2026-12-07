/*
 * Unit tests of the WebView version check (WebViewRequirement.kt).
 */
package tv.stargazing.app.webview

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WebViewRequirementTest {
    private val systemWebView = "com.google.android.webview"

    @Test
    fun acceptsChromium111AndLater() {
        for (version in listOf("111.0.5563.116", "111", "131.0.6778.135", " 142.0.7444.0 ")) {
            assertTrue(version, isWebViewSupported(systemWebView, version))
        }
        assertTrue(isWebViewSupported("com.android.chrome", "120.0.6099.230"))
    }

    @Test
    fun refusesOlderChromium() {
        for (version in listOf("110.0.5481.153", "99.0.4844.88", "74.0.3729.186", "4")) {
            assertFalse(version, isWebViewSupported(systemWebView, version))
        }
        assertFalse(isWebViewSupported("com.android.chrome", "83.0.4103.106"))
    }

    @Test
    fun letsThroughWhatItCantTell() {
        assertTrue(isWebViewSupported("com.huawei.webview", "12.1.2.322"))
        assertTrue(isWebViewSupported(systemWebView, null))
        assertTrue(isWebViewSupported(systemWebView, "dev-build"))
    }
}
