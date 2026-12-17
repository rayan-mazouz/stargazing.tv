/*
 * Holds the Android stream proxy's constants to the shared rules (packages/stream-proxy/rules.json),
 * which the desktop proxy reads directly: each Kotlin constant must equal its rule, so a rule
 * changed on one side and not the other fails here.
 */
package tv.stargazing.app.streams

import org.junit.Assert.assertEquals
import org.junit.Test

class StreamProxyRulesTest {
    private val rules = jsonObject(readRepositoryJson("packages/stream-proxy/rules.json"))

    /** The rule at [path] (keys from the root of rules.json). */
    private fun rule(vararg path: String): Any? = path.fold<String, Any?>(rules) { value, key -> jsonObject(value)[key] }

    private fun pattern(vararg path: String): String = jsonString(rule(*path))

    @Test
    fun theRequestRules() {
        assertEquals(jsonString(rule("path")), STREAM_PROXY_PATH)
        assertEquals(jsonString(rule("method")), STREAM_PROXY_METHOD)
        assertEquals(jsonString(rule("queryParameter")), URL_PARAMETER)
        assertEquals(jsonString(rule("headerSetParameter")), HEADER_SET_PARAMETER)
        assertEquals(jsonString(rule("range", "header")), RANGE_HEADER)
        assertEquals(pattern("range", "pattern"), SINGLE_BYTE_RANGE.pattern)
    }

    @Test
    fun theUrlRules() {
        assertEquals(jsonInt(rule("url", "maxLength")), MAX_URL_LENGTH)
        assertEquals(pattern("url", "characters"), URL_CHARACTERS.pattern)
        assertEquals(jsonString(rule("url", "prefix")), URL_PREFIX)
        assertEquals(pattern("url", "authority"), AUTHORITY.pattern)
        assertEquals(jsonInt(rule("url", "maxPort")), MAX_PORT)
        assertEquals(pattern("url", "scheme"), SCHEME.pattern)
    }

    @Test
    fun theHostRules() {
        assertEquals(jsonInt(rule("host", "maxLength")), MAX_HOST_LENGTH)
        assertEquals(jsonInt(rule("host", "minLabels")), MIN_LABELS)
        assertEquals(pattern("host", "label"), LABEL.pattern)
        assertEquals(pattern("host", "lastLabel"), LAST_LABEL.pattern)
        assertEquals(jsonArray(rule("host", "localNames")).map(::jsonString).toSet(), LOCAL_NAMES)
    }

    @Test
    fun theUpstreamRules() {
        assertEquals(jsonString(rule("encoding")), ENCODING)
        assertEquals(jsonArray(rule("redirects", "statuses")).map(::jsonInt).toSet(), REDIRECT_STATUSES)
        assertEquals(jsonInt(rule("redirects", "max")), MAX_REDIRECTS)
        assertEquals(jsonInt(rule("timeouts", "responseMs")), RESPONSE_TIMEOUT_MS)
        assertEquals(jsonInt(rule("timeouts", "bodyIdleMs")), BODY_IDLE_TIMEOUT_MS)
    }

    @Test
    fun theAnswerRules() {
        val relayed = jsonArray(rule("relayedStatuses")).map { jsonObject(it) }.map { jsonInt(it["min"])..jsonInt(it["max"]) }
        assertEquals(relayed, RELAYED_STATUSES)
        assertEquals(pattern("contentType", "mediaType"), MEDIA_TYPE.pattern)
        assertEquals(pattern("contentType", "charset"), CHARSET.pattern)
        assertEquals(jsonStrings(rule("passedHeaders")), RELAYED_HEADERS.mapValues { it.value.pattern })
    }

    @Test
    fun thePostRule() {
        assertEquals(jsonString(rule("post", "method")), STREAM_POST_METHOD)
        assertEquals(jsonString(rule("post", "url")), STREAM_POST_URL)
        assertEquals(jsonString(rule("post", "headerSet")), STREAM_POST_HEADER_SET)
        assertEquals(jsonString(rule("post", "contentType")), STREAM_POST_CONTENT_TYPE)
        assertEquals(pattern("post", "body"), STREAM_POST_BODY.pattern)
        assertEquals(jsonInt(rule("post", "maxBodyBytes")), MAX_STREAM_POST_BODY_BYTES)
        assertEquals(jsonInt(rule("post", "maxResponseBytes")), MAX_STREAM_POST_RESPONSE_BYTES)
    }

    @Test
    fun theStatuses() {
        assertEquals(jsonInt(rule("statuses", "methodNotAllowed")), METHOD_NOT_ALLOWED)
        assertEquals(jsonInt(rule("statuses", "badRequest")), BAD_REQUEST)
        assertEquals(jsonInt(rule("statuses", "badGateway")), BAD_GATEWAY)
        assertEquals(jsonInt(rule("statuses", "gatewayTimeout")), GATEWAY_TIMEOUT)
    }
}
