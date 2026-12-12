/*
 * Turns Android's org.json values into plain Kotlin values (maps, lists, strings, longs, doubles,
 * booleans and nulls), the shape the plugin's readers take (judgeAndroidFeed, readWindowPlayback),
 * so the JVM tests hold them to plain values. Integers are always longs, as the JVM tests' parser
 * gives them, so the readers see the same values on both.
 *
 * The end of the document is found with `nextClean`, not `more`: Android's `more` answers that
 * anything follows the value, the newline every file we read ends with included, so a document
 * that is exactly one value would be refused.
 */
package tv.stargazing.app.json

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import org.json.JSONTokener

/**
 * The JSON document [text], as plain Kotlin values.
 *
 * @throws JSONException When [text] isn't one JSON value.
 */
fun parseJson(text: String): Any? {
    val tokener = JSONTokener(text)
    val value = tokener.nextValue()
    if (tokener.nextClean().code != 0) throw JSONException("unexpected text after the JSON value")
    return plain(value)
}

private fun plain(value: Any?): Any? =
    when (value) {
        is JSONObject -> value.keys().asSequence().associateWith { plain(value.get(it)) }
        is JSONArray -> (0 until value.length()).map { plain(value.get(it)) }
        JSONObject.NULL -> null
        is Int -> value.toLong()
        is Long -> value
        is Number -> value.toDouble()
        else -> value
    }
