/*
 * Instrumented tests of the Android shell, on a device or emulator (`just android-device-test`):
 * the stream proxy answers the page's requests on the app's origin and refuses what its rules
 * refuse, Android's HttpURLConnection sends the playback headers (the JVM's drops Origin),
 * Capacitor's HTTP and cookie plugins never load, no cookie handler is installed, and the page
 * can't change the folder the app is served from. None of them reaches the network.
 */
package tv.stargazing.app

import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.net.CookieHandler
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import tv.stargazing.app.streams.StreamProxy
import tv.stargazing.app.webview.AppWebViewClient
import tv.stargazing.app.webview.LockedWebViewPlugin

@RunWith(AndroidJUnit4::class)
class AppShellTest {
    private lateinit var scenario: ActivityScenario<MainActivity>

    @Before
    fun launch() {
        scenario = ActivityScenario.launch(MainActivity::class.java)
        // Waits for the app's page itself (real loading of the bundled build, measured well under
        // ten seconds on an emulator), since the requests below are made from it.
        assertEquals("\"complete\"", evaluateUntil("document.readyState") { it == "\"complete\"" })
    }

    @After
    fun close() {
        scenario.close()
    }

    @Test
    fun streamProxyRefusesWhatItsRulesRefuse() {
        val requests =
            mapOf(
                "fetch('/stream?url=' + encodeURIComponent('https://127.0.0.1/a.ts'))" to 400,
                "fetch('/stream?url=' + encodeURIComponent('http://cdn.example.com/a.ts'))" to 400,
                "fetch('/stream')" to 400,
                "fetch('/stream?url=' + encodeURIComponent('https://cdn.example.com/a.ts') + '&cookie=1')" to 400,
                "fetch('/stream?url=' + encodeURIComponent('https://cdn.example.com/a.ts'), { method: 'POST' })" to 405,
            )
        for ((request, status) in requests) assertEquals(request, status.toString(), statusOf(request))
    }

    @Test
    fun relaysRangeAnswersUnchanged() {
        // A host answering `bytes=10-19` of a 100-byte file: the ten bytes 10 to 19.
        val segment = ByteArray(10) { (10 + it).toByte() }
        val upstream =
            StreamProxy { url ->
                FakeConnection(url, 206, segment, mapOf("Content-Type" to "video/mp2t", "Content-Range" to "bytes 10-19/100"))
            }
        scenario.onActivity { it.bridge.setWebViewClient(AppWebViewClient(it.bridge, upstream)) }
        evaluate(
            "window.testStatus = undefined; fetch('/stream?url=' + encodeURIComponent('https://cdn.example.com/a.ts'), { headers: { Range: 'bytes=10-19' } })" +
                ".then(async (r) => { window.testStatus = r.status + ' ' + r.headers.get('content-range') + ' ' + Array.from(new Uint8Array(await r.arrayBuffer())).join(','); }," +
                " (e) => { window.testStatus = 'error: ' + e; })",
        )
        assertEquals(
            "206 bytes 10-19/100 10,11,12,13,14,15,16,17,18,19",
            evaluateUntil("window.testStatus") { it != "null" }.removeSurrounding("\""),
        )
    }

    @Test
    fun theWebViewRefusesInvalidRangesItself() {
        val request = "fetch('/stream?url=' + encodeURIComponent('https://cdn.example.com/a.ts'), { headers: { Range: 'bytes=9-1' } })"
        assertEquals("error: TypeError: Failed to fetch", statusOf(request))
    }

    @Test
    fun otherPathsStillServeTheApp() {
        assertEquals("200", statusOf("fetch('/streams')"))
    }

    @Test
    fun capacitorsHttpAndCookiePluginsNeverLoad() {
        scenario.onActivity {
            assertNull(it.bridge.getPlugin("CapacitorHttp"))
            assertNull(it.bridge.getPlugin("CapacitorCookies"))
        }
    }

    @Test
    fun thePageCantChangeTheServedFolder() {
        scenario.onActivity {
            val plugin = it.bridge.getPlugin("WebView")
            assertTrue(plugin?.instance is LockedWebViewPlugin)
            // Only the methods every plugin inherits from Capacitor's `Plugin` (listeners and
            // permissions), none of its `WebView` plugin's.
            val methods = plugin?.methods?.map { method -> method.name }?.toSet()
            assertEquals(setOf("addListener", "removeListener", "removeAllListeners", "checkPermissions", "requestPermissions"), methods)
        }
    }

    @Test
    fun noCookieHandlerIsInstalled() {
        assertNull(CookieHandler.getDefault())
    }

    @Test
    fun androidSendsThePlaybackHeaders() {
        val connection = URL("https://cdn.example.com/a.m3u8").openConnection() as HttpURLConnection
        connection.setRequestProperty("Origin", "https://cinejoy.pk")
        connection.setRequestProperty("Referer", "https://cinejoy.pk/")
        assertEquals(listOf("https://cinejoy.pk"), connection.requestProperties["Origin"])
        assertEquals(listOf("https://cinejoy.pk/"), connection.requestProperties["Referer"])
    }

    /** The status of the response to `request` (a fetch from the app's page), as a JSON string. */
    private fun statusOf(request: String): String {
        evaluate("window.testStatus = undefined; $request.then((r) => { window.testStatus = String(r.status); }, (e) => { window.testStatus = 'error: ' + e; })")
        return evaluateUntil("window.testStatus") { it != "null" }.removeSurrounding("\"")
    }

    /** Evaluates `script` in the page until `done` accepts its JSON result, for at most 20 s. */
    private fun evaluateUntil(script: String, done: (String) -> Boolean): String {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20)
        while (true) {
            val result = evaluate(script)
            if (done(result) || System.nanoTime() > deadline) return result
            Thread.sleep(100)
        }
    }

    /** Evaluates `script` in the page and returns its result as JSON. */
    private fun evaluate(script: String): String {
        val latch = CountDownLatch(1)
        var result = "null"
        scenario.onActivity { activity ->
            activity.bridge.webView.evaluateJavascript(script) {
                result = it
                latch.countDown()
            }
        }
        latch.await(10, TimeUnit.SECONDS)
        return result
    }
}
