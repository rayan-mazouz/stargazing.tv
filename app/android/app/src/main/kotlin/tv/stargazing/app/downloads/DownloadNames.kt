/*
 * The names of downloaded files, held to the same rules as the app's and the desktop shell's
 * (`packages/bridge/src/download-names.ts`): a base name the app builds from the title, checked
 * again here before anything is written, completed with an extension from a fixed list, and
 * numbered ("Name (2)") when the name is taken. A base name that passes is one file name: never a
 * path, never hidden, never a device name, never a broken character, never disguised by
 * right-to-left overrides.
 */
package tv.stargazing.app.downloads

/** The longest base name, in UTF-16 code units, as in `download-names.ts`. */
const val MAXIMUM_BASE_NAME_LENGTH = 120

/** The highest copy number tried when a name is taken ("Name (2)" to "Name (99)"), as on desktop. */
const val MAXIMUM_COPY_NUMBER = 99

/** A downloaded video's format: its extension, and its type for MediaStore and the media scanner. */
enum class VideoFormat(val extension: String, val mimeType: String) {
    FRAGMENTED_MP4("mp4", "video/mp4"),
    MPEG_TS("ts", "video/mp2t");

    companion object {
        /** The format whose extension is [extension] (`mp4` or `ts`), or `null`. */
        fun ofExtension(extension: String): VideoFormat? = entries.firstOrNull { it.extension == extension }
    }
}

/** The type of the subtitles saved beside a download. */
const val SUBTITLES_MIME_TYPE = "application/x-subrip"

/** A subtitle file's language in its name (`<name>.<language>.srt`): ISO 639-1 or 639-2. */
private val SUBTITLE_LANGUAGE = Regex("^[a-z]{2,3}$")

/** Windows' device names, which no file may be named, whatever its extension. */
private val RESERVED_NAME = Regex("^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\\.|$)", RegexOption.IGNORE_CASE)

/** A copy number at the end of a stem: " (2)" to " (99)". */
private val COPY_SUFFIX = Regex(" \\((?:[2-9]|[1-9][0-9])\\)$")

/** Whether [language] is a language the subtitles' name may carry. */
fun isSubtitleLanguage(language: String): Boolean = SUBTITLE_LANGUAGE.matches(language)

/** Whether [name] is a base name the app may build and the shell may write. */
fun isDownloadBaseName(name: String): Boolean =
    name.isNotEmpty() &&
        name.length <= MAXIMUM_BASE_NAME_LENGTH &&
        isWellFormed(name) &&
        !isTrimmedWhitespace(name.first()) &&
        !isTrimmedWhitespace(name.last()) &&
        !name.startsWith('.') &&
        !name.endsWith('.') &&
        name.none(::isForbiddenNameCharacter) &&
        !RESERVED_NAME.containsMatchIn(name)

/** Whether [stem] is a base name, or a base name with a copy number ("Name (2)"). */
fun isDownloadStem(stem: String): Boolean = isDownloadBaseName(stem) || isDownloadBaseName(stem.replace(COPY_SUFFIX, ""))

/** [stem] as its copy [number]: itself for 1, "Name (2)" for 2, and so on. */
fun copyStem(stem: String, number: Int): String = if (number == 1) stem else "$stem ($number)"

/**
 * The first of [stem], "[stem] (2)", … "[stem] (99)" whose video name (with [format]'s extension)
 * and subtitles name (for [language], when there are subtitles) are both free by [exists], or
 * `null` when all are taken. Never a name [exists] says is taken, so nothing is overwritten.
 */
fun freeDownloadStem(stem: String, format: VideoFormat, language: String?, exists: (String) -> Boolean): String? =
    (1..MAXIMUM_COPY_NUMBER)
        .map { copyStem(stem, it) }
        .firstOrNull { candidate ->
            !exists("$candidate.${format.extension}") && (language == null || !exists(subtitlesName(candidate, language)))
        }

/** The name of the subtitles of the video named [stem]: `<stem>.<language>.srt`. */
fun subtitlesName(stem: String, language: String): String = "$stem.$language.srt"

/** Whether [text] has no lone surrogate, as JavaScript's `String.prototype.isWellFormed`. */
private fun isWellFormed(text: String): Boolean {
    var index = 0
    while (index < text.length) {
        val character = text[index]
        if (character.isHighSurrogate()) {
            if (index + 1 >= text.length || !text[index + 1].isLowSurrogate()) return false
            index += 2
        } else {
            if (character.isLowSurrogate()) return false
            index += 1
        }
    }
    return true
}

/**
 * Whether JavaScript's `String.prototype.trim` removes [character]: its white space and line
 * terminators. Kotlin's `isWhitespace` differs (it misses U+FEFF), and the rules must match.
 */
private fun isTrimmedWhitespace(character: Char): Boolean =
    character in "\t\n\u000B\u000C\r\u2028\u2029\uFEFF" || Character.getType(character) == Character.SPACE_SEPARATOR.toInt()

/**
 * Characters no file name may hold: Windows' reserved ones, control characters, and the invisible
 * direction marks and overrides that can make a name read as another.
 */
private fun isForbiddenNameCharacter(character: Char): Boolean =
    character in "<>:\"/\\|?*" ||
        character <= '\u001F' ||
        character == '\u007F' ||
        character == '\u200E' ||
        character == '\u200F' ||
        character in '\u202A'..'\u202E' ||
        character in '\u2066'..'\u2069'
