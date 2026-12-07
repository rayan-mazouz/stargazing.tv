/*
 * Unit tests of the stream proxy's host and URL rules (PublicHost.kt): which hosts count as
 * public domain names, and which URLs the proxy accepts.
 */
package tv.stargazing.app.streams

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PublicHostTest {
    @Test
    fun acceptsPublicDomainNames() {
        for (host in listOf("cdn.example.com", "a.b.c.example.net", "EXAMPLE.ORG", "example.com.", "x-1.example.io")) {
            assertTrue(host, isPublicDomainName(host))
        }
    }

    @Test
    fun refusesAddressesAndLocalNames() {
        val refused =
            listOf(
                "",
                "localhost",
                "app.localhost",
                "LOCALHOST.",
                "router",
                "127.0.0.1",
                "10.0.0.1",
                "192.168.1.1.",
                "0x7f.1",
                "example.0x1",
                "example.123",
                "example.1a",
                "cdn.example.com..",
                "[::1]",
                "::1",
                "-bad.example.com",
                "bad-.example.com",
                "under_score.example.com",
                "exa mple.com",
                "ex..ample.com",
                "bücher.example",
                "a".repeat(64) + ".example.com",
            )
        for (host in refused) assertFalse(host, isPublicDomainName(host))
    }

    @Test
    fun refusesNamesLongerThan253Characters() {
        val label = "a".repeat(63)
        val name = listOf(label, label, label, "a".repeat(61), "com").joinToString(".")
        assertEquals(257, name.length)
        assertFalse(isPublicDomainName(name))
    }

    @Test
    fun acceptsHttpsUrlsOnPublicHosts() {
        val url = parsePublicHttpsUrl("https://cdn.example.com:8443/hls/index.m3u8?token=a%2Fb")
        assertEquals("cdn.example.com", url?.host)
        assertEquals(8443, url?.port)
        assertEquals("token=a%2Fb", url?.rawQuery)
    }

    @Test
    fun acceptsUppercaseSchemesAndHostsAndEveryPort() {
        assertEquals("CDN.Example.COM", parsePublicHttpsUrl("HTTPS://CDN.Example.COM/a.m3u8")?.host)
        assertEquals(1, parsePublicHttpsUrl("https://cdn.example.com:1/a.m3u8")?.port)
        assertEquals(65_535, parsePublicHttpsUrl("https://cdn.example.com:65535/a.m3u8")?.port)
    }

    @Test
    fun refusesOtherUrls() {
        val refused =
            listOf(
                "http://cdn.example.com/a.m3u8",
                "ftp://cdn.example.com/a.m3u8",
                "file:///etc/hosts",
                "https://127.0.0.1/a.m3u8",
                "https://[::1]/a.m3u8",
                "https://localhost/stream",
                "https://user:secret@cdn.example.com/a.m3u8",
                "https://cdn.example.com@127.0.0.1/a.m3u8",
                "https://cdn.example.com/a.m3u8#fragment",
                "https://@cdn.example.com/a.m3u8",
                "https://cdn.example.com:0/a.m3u8",
                "https://cdn.example.com:65536/a.m3u8",
                "https://cdn.example.com:99999/a.m3u8",
                "https://cdn.example.com:/a.m3u8",
                "https://example.1a/a.m3u8",
                "https://cdn.example.com/ü.m3u8",
                "https://cdn.example.com/a|b.m3u8",
                "https://cdn.example.com/a.m3u8?x=[1]",
                "https://cdn.example.com/a%ZZ.m3u8",
                "https://cdn.example.com/a b.m3u8",
                "https://cdn.example.com/a.m3u8\r\nX-Injected: 1",
                "//cdn.example.com/a.m3u8",
                "/a.m3u8",
                "https:cdn.example.com",
                "https://cdn.example.com/" + "a".repeat(MAX_URL_LENGTH),
            )
        for (url in refused) assertNull(url, parsePublicHttpsUrl(url))
    }
}
