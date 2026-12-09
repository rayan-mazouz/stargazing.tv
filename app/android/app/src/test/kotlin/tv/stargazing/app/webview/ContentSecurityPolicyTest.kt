/*
 * Unit tests of the app's policy as a header (ContentSecurityPolicy.kt): read back from the page
 * as SvelteKit writes it, then sent unchanged with every bundled file but pages.
 */
package tv.stargazing.app.webview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ContentSecurityPolicyTest {
    private val policy =
        "default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'sha256-abc='; worker-src 'self'; connect-src 'self' https://api.themoviedb.org"

    /** The tag as SvelteKit writes it, its quotes escaped. */
    private val tag = """<meta http-equiv="content-security-policy" content="${policy.replace("'", "&#39;")}">"""

    private val page = """<!doctype html><html><head><meta charset="utf-8">$tag<link rel="modulepreload" href="/_app/x.js"></head></html>"""

    @Test
    fun sendsThePagesPolicyWithAWorkerScript() {
        val pagePolicy = policyFromIndexHtml(page)
        assertEquals(policy, pagePolicy)
        val headers = bundledResponseHeaders(mapOf("Cache-Control" to "no-cache"), "text/javascript", pagePolicy!!)
        assertEquals(mapOf("Cache-Control" to "no-cache", CONTENT_SECURITY_POLICY_HEADER to policy), headers)
        assertEquals(mapOf(CONTENT_SECURITY_POLICY_HEADER to policy), bundledResponseHeaders(null, "application/wasm", policy))
    }

    @Test
    fun leavesPagesToTheirTag() {
        val headers = mapOf("Cache-Control" to "no-cache")
        assertEquals(headers, bundledResponseHeaders(headers, "text/html", policy))
        assertNull(bundledResponseHeaders(null, "TEXT/HTML", policy))
    }

    @Test
    fun keepsAPolicyCapacitorSetAlongsideTheApps() {
        val headers = bundledResponseHeaders(mapOf("content-security-policy" to "sandbox"), "image/png", policy)
        assertEquals(mapOf(CONTENT_SECURITY_POLICY_HEADER to "sandbox, $policy"), headers)
    }

    @Test
    fun unescapesThePolicy() {
        val escaped = """<meta http-equiv="content-security-policy" content="default-src &#39;none&#39;; img-src a&amp;b">"""
        assertEquals("default-src 'none'; img-src a&b", policyFromIndexHtml(escaped))
    }

    @Test
    fun refusesAPageWithoutExactlyOneFullPolicy() {
        assertNull(policyFromIndexHtml("<head></head>"))
        assertNull(policyFromIndexHtml(tag + tag))
        assertNull(policyFromIndexHtml("""<meta http-equiv="content-security-policy" content="script-src &#39;self&#39;">"""))
    }
}
