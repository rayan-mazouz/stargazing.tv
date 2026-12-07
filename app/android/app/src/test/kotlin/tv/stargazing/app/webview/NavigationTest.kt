/*
 * Unit tests of the navigation rules (Navigation.kt): the app's pages load, `https:` links leave
 * for the browser, the stream proxy's path and every other scheme are refused.
 */
package tv.stargazing.app.webview

import java.net.URI
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NavigationTest {
    private val app = URI("https://localhost")

    @Test
    fun loadsTheAppsOwnPages() {
        for (url in listOf("https://localhost", "https://localhost/", "https://localhost/title/movie/603?x=1#top", "https://LOCALHOST/browse")) {
            assertEquals(url, Navigation.App, navigationFor(url, app))
        }
    }

    @Test
    fun opensHttpsLinksInTheBrowser() {
        val links =
            listOf(
                "https://www.imdb.com/title/tt0133093/",
                "https://www.imdb.com/name/nm0000206/",
                "https://www.instagram.com/keanureeves/",
                "https://x.com/keanu",
                "https://www.facebook.com/KeanuReeves",
                "https://www.tiktok.com/@keanu",
            )
        for (url in links) assertEquals(url, Navigation.External(URI(url)), navigationFor(url, app))
    }

    @Test
    fun refusesEverythingElse() {
        val refused =
            listOf(
                "https://localhost/stream?url=https%3A%2F%2Fcdn.example.com%2Fa.m3u8",
                "http://localhost/",
                "https://localhost:8443/",
                "https://user@localhost/",
                "http://www.imdb.com/",
                "https://127.0.0.1/",
                "https://user:secret@example.com/",
                "intent://scan/#Intent;scheme=zxing;package=com.example;end",
                "market://details?id=com.example",
                "tel:+15555550100",
                "mailto:someone@example.com",
                "file:///sdcard/Download/a.html",
                "content://com.example.provider/a",
                "javascript:alert(1)",
                "data:text/html,hello",
                "stargazing://together/7KQ2M9XD4TJR",
                "not a url",
            )
        for (url in refused) assertEquals(url, Navigation.Refused, navigationFor(url, app))
    }

    @Test
    fun matchesTheAppOriginExactly() {
        assertTrue(isAppUrl(URI("https://localhost/a"), app))
        assertFalse(isAppUrl(URI("https://localhost.example.com/a"), app))
        assertFalse(isAppUrl(URI("https://example.com/localhost"), app))
    }
}
