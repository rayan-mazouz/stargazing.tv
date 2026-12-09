/*
 * Reads the repository's JSON files that the Android tests hold the Kotlin code to (telescope's
 * playback headers, the stream proxy's rules and conformance cases, the backup names), from the
 * repository folder Gradle passes as the system property `stargazing.repository`. A small JSON
 * parser of its own: Android's org.json is a stub in JVM unit tests, and these files need no
 * more than this.
 */
package tv.stargazing.app.streams

import java.io.File

/** The parsed content of the repository file at [path] (relative to the repository's root). */
fun readRepositoryJson(path: String): Any? {
    val repository = System.getProperty("stargazing.repository") ?: error("stargazing.repository is not set (see app/build.gradle)")
    return JsonParser(File(repository, path).readText()).parseDocument()
}

/** [value] as a JSON object. */
fun jsonObject(value: Any?): Map<String, Any?> =
    (value as? Map<*, *>)?.entries?.associate { (key, item) -> key.toString() to item } ?: error("not a JSON object: $value")

/** [value] as a JSON array. */
fun jsonArray(value: Any?): List<Any?> = value as? List<*> ?: error("not a JSON array: $value")

/** [value] as a JSON string. */
fun jsonString(value: Any?): String = value as? String ?: error("not a JSON string: $value")

/** [value] as a JSON integer. */
fun jsonInt(value: Any?): Int = (value as? Long)?.toInt() ?: error("not a JSON integer: $value")

/** [value] as a JSON boolean. */
fun jsonBoolean(value: Any?): Boolean = value as? Boolean ?: error("not a JSON boolean: $value")

/** [value] as a JSON object of strings. */
fun jsonStrings(value: Any?): Map<String, String> = jsonObject(value).mapValues { jsonString(it.value) }

/**
 * Parses JSON text into maps (in their order), lists, strings, longs, doubles, booleans and nulls.
 * Fails on anything that isn't JSON.
 */
private class JsonParser(private val text: String) {
    private var index = 0

    fun parseDocument(): Any? {
        val value = parseValue()
        skipWhitespace()
        check(index == text.length) { "unexpected text at $index" }
        return value
    }

    private fun parseValue(): Any? {
        skipWhitespace()
        check(index < text.length) { "unexpected end" }
        return when (text[index]) {
            '{' -> parseObject()
            '[' -> parseArray()
            '"' -> parseString()
            't' -> literal("true", true)
            'f' -> literal("false", false)
            'n' -> literal("null", null)
            else -> parseNumber()
        }
    }

    private fun parseObject(): Map<String, Any?> {
        val members = linkedMapOf<String, Any?>()
        index++
        skipWhitespace()
        if (text[index] == '}') return members.also { index++ }
        while (true) {
            skipWhitespace()
            val key = parseString()
            skipWhitespace()
            expect(':')
            members[key] = parseValue()
            skipWhitespace()
            if (text[index] == '}') return members.also { index++ }
            expect(',')
        }
    }

    private fun parseArray(): List<Any?> {
        val items = mutableListOf<Any?>()
        index++
        skipWhitespace()
        if (text[index] == ']') return items.also { index++ }
        while (true) {
            items += parseValue()
            skipWhitespace()
            if (text[index] == ']') return items.also { index++ }
            expect(',')
        }
    }

    private fun parseString(): String {
        expect('"')
        val value = StringBuilder()
        while (true) {
            val character = text[index++]
            when {
                character == '"' -> return value.toString()
                character != '\\' -> value.append(character)
                else -> value.append(parseEscape())
            }
        }
    }

    private fun parseEscape(): Char =
        when (val escape = text[index++]) {
            '"', '\\', '/' -> escape
            'b' -> '\b'
            'f' -> '\u000C'
            'n' -> '\n'
            'r' -> '\r'
            't' -> '\t'
            'u' -> text.substring(index, index + 4).toInt(16).toChar().also { index += 4 }
            else -> error("invalid escape \\$escape at $index")
        }

    private fun parseNumber(): Any {
        val start = index
        while (index < text.length && text[index] in "+-0123456789.eE") index++
        val number = text.substring(start, index)
        return number.toLongOrNull() ?: number.toDoubleOrNull() ?: error("invalid number at $start")
    }

    private fun literal(word: String, value: Any?): Any? {
        check(text.startsWith(word, index)) { "invalid literal at $index" }
        index += word.length
        return value
    }

    private fun expect(character: Char) {
        check(index < text.length && text[index] == character) { "expected $character at $index" }
        index++
    }

    private fun skipWhitespace() {
        while (index < text.length && text[index] in " \t\r\n") index++
    }
}
