/*
 * Holds `parseJson` to Android's own org.json, which the JVM unit tests can't (it is a stub there):
 * the plugin reads files that end with a newline (the update feed, the window's playback state),
 * a document made of one value and whitespace is one value, text after the value is still refused,
 * and integers come out as longs.
 */
package tv.stargazing.app.json

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class JsonValuesTest {
    @Test
    fun readsADocumentThatEndsWithANewline() {
        assertEquals(
            mapOf("version" to 0L, "versionName" to "26.12.12"),
            parseJson("{\"version\": 0, \"versionName\": \"26.12.12\"}\n"),
        )
    }

    @Test
    fun readsTrailingWhitespace() {
        assertEquals(listOf(1L), parseJson("[1]  \n\t\n"))
    }

    @Test
    fun refusesTextAfterTheValue() {
        assertThrows(JSONException::class.java) { parseJson("{\"version\": 0}x") }
    }

    @Test
    fun givesIntegersAsLongs() {
        assertEquals(mapOf("size" to 2001949L), parseJson("{\"size\": 2001949}"))
    }
}
