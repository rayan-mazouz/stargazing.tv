/*
 * Holds the Kotlin backup name rules (BackupNames.kt) to `packages/bridge/backup-names.json`,
 * the rules the app and the desktop shell read: the same pattern, suffix and limits, and every
 * shared case accepted or refused alike.
 */
package tv.stargazing.app.backups

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import tv.stargazing.app.streams.jsonArray
import tv.stargazing.app.streams.jsonInt
import tv.stargazing.app.streams.jsonObject
import tv.stargazing.app.streams.jsonString
import tv.stargazing.app.streams.readRepositoryJson

class BackupNamesTest {
    private val rules = jsonObject(readRepositoryJson("packages/bridge/backup-names.json"))
    private val cases = jsonObject(rules["cases"])

    private fun names(key: String): List<String> = jsonArray(cases[key]).map(::jsonString)

    @Test
    fun matchesTheSharedRules() {
        assertEquals(jsonString(rules["pattern"]), BACKUP_NAME_PATTERN)
        assertEquals(jsonString(rules["partialSuffix"]), PARTIAL_SUFFIX)
        assertEquals(jsonInt(rules["maximumBytes"]), MAXIMUM_BACKUP_BYTES)
    }

    @Test
    fun acceptsTheSharedBackups() {
        for (name in names("backups")) {
            assertTrue(name, isBackupName(name))
            assertFalse(name, isPartialBackupName(name))
            assertTrue(name, isPartialBackupName(partialNameOf(name)))
        }
    }

    @Test
    fun acceptsTheSharedPartialFiles() {
        for (name in names("partials")) {
            assertTrue(name, isPartialBackupName(name))
            assertFalse(name, isBackupName(name))
        }
    }

    @Test
    fun refusesTheSharedLookAlikes() {
        for (name in names("refused")) {
            assertFalse(name, isBackupName(name))
            assertFalse(name, isPartialBackupName(name))
        }
    }
}
