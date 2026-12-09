/*
 * The names of backup files (AGENTS.md, Backups), the same rules as the app's and the desktop
 * shell's: `packages/bridge/backup-names.json` is their one source, and BackupNamesTest holds
 * these constants to it. The plugin reads, writes and deletes no other name.
 */
package tv.stargazing.app.backups

/** The shape of every backup's name, of any device. */
const val BACKUP_NAME_PATTERN =
    "stargazing-backup-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}Z-[0-9a-hjkmnp-tv-z]{8}\\.json"

/** What follows a backup's name in the name of its partial file. */
const val PARTIAL_SUFFIX = ".partial"

/** The largest backup file read or written, in bytes. */
const val MAXIMUM_BACKUP_BYTES = 8_388_608

/** The most names a listing returns: the newest. */
const val MAXIMUM_LISTED_BACKUPS = 5000

private val backupName = Regex(BACKUP_NAME_PATTERN)
private val partialName = Regex(BACKUP_NAME_PATTERN + Regex.escape(PARTIAL_SUFFIX))

/** Whether [name] is a backup's name. */
fun isBackupName(name: String): Boolean = backupName.matches(name)

/** Whether [name] is a backup's partial file's name. */
fun isPartialBackupName(name: String): Boolean = partialName.matches(name)

/** The name of the partial file of the backup [name]. */
fun partialNameOf(name: String): String = name + PARTIAL_SUFFIX
