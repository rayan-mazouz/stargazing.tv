/*
 * The app's content security policy as a response header. The page carries the policy in a
 * `<meta>` tag, which covers the page alone: a worker script (hls.js's, the downloads worker)
 * takes its policy from its own response's headers, and Capacitor serves none, so without the
 * header a worker could fetch anything and compile WebAssembly unchecked. The header holds the
 * very policy SvelteKit wrote into the bundled `index.html` (built from the public configuration,
 * `app/vite.config.ts`), read back at start as the desktop shell does, so the two never drift.
 * Pages keep the tag alone: where the WebView can't add scripts at document start, Capacitor
 * writes its bridge into the page before the tag, inline, which the header would refuse.
 */
package tv.stargazing.app.webview

/** The header's name. */
const val CONTENT_SECURITY_POLICY_HEADER = "Content-Security-Policy"

/** The tag SvelteKit writes, with the policy in its `content` attribute. */
private val POLICY_META_PATTERN = Regex("""<meta http-equiv="content-security-policy" content="([^"]*)">""", RegexOption.IGNORE_CASE)

/** The characters SvelteKit escapes in an attribute value, and what they stand for. */
private val ATTRIBUTE_ENTITIES = mapOf("&amp;" to "&", "&quot;" to "\"", "&#39;" to "'", "&lt;" to "<", "&gt;" to ">")

private val ENTITY_PATTERN = Regex("&(?:amp|quot|#39|lt|gt);")

/**
 * The policy in the bundled `index.html`, or null unless the page holds exactly one policy tag
 * with a `default-src` directive (a build that lost its policy must not start).
 */
fun policyFromIndexHtml(html: String): String? {
    val match = POLICY_META_PATTERN.findAll(html).singleOrNull() ?: return null
    val policy = ENTITY_PATTERN.replace(match.groupValues[1]) { ATTRIBUTE_ENTITIES.getValue(it.value) }
    return policy.takeIf { it.split(';').any { directive -> directive.trim().startsWith("default-src ") } }
}

/**
 * The headers of a bundled response of [mimeType]: [headers] with [policy] added, unless it is a
 * page. A policy Capacitor set already stays, joined to ours, so both apply.
 */
fun bundledResponseHeaders(headers: Map<String, String>?, mimeType: String?, policy: String): Map<String, String>? {
    if (mimeType.equals("text/html", ignoreCase = true)) return headers
    val others = headers.orEmpty().filterKeys { !it.equals(CONTENT_SECURITY_POLICY_HEADER, ignoreCase = true) }
    val existing = headers.orEmpty().entries.firstOrNull { it.key.equals(CONTENT_SECURITY_POLICY_HEADER, ignoreCase = true) }?.value
    return others + (CONTENT_SECURITY_POLICY_HEADER to (if (existing == null) policy else "$existing, $policy"))
}
