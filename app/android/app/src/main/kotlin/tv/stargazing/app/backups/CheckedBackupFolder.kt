/*
 * The guard in front of every backup folder: only backup names reach the storage (a backup's
 * name to write or read; that or its partial file's to delete), and only those names leave it,
 * the newest first and at most MAXIMUM_LISTED_BACKUPS of them. Names never hold a separator, so
 * no path outside the folder can be named. A refused name fails without touching the storage.
 */
package tv.stargazing.app.backups

/** [folder], letting only backup names through. */
class CheckedBackupFolder(private val folder: BackupFolder) : BackupFolder {
    override fun list(): FolderResult<List<String>> =
        when (val listed = folder.list()) {
            is FolderResult.Failed -> listed
            is FolderResult.Done ->
                FolderResult.Done(
                    listed.value
                        .filter { isBackupName(it) || isPartialBackupName(it) }
                        .distinct()
                        .sortedDescending()
                        .take(MAXIMUM_LISTED_BACKUPS),
                )
        }

    override fun write(name: String, bytes: ByteArray): FolderResult<Unit> {
        if (!isBackupName(name)) return FolderResult.Failed(FolderError.FAILED)
        if (bytes.size > MAXIMUM_BACKUP_BYTES) return FolderResult.Failed(FolderError.TOO_LARGE)
        return folder.write(name, bytes)
    }

    override fun read(name: String): FolderResult<ByteArray> =
        if (isBackupName(name)) folder.read(name) else FolderResult.Failed(FolderError.FAILED)

    override fun delete(name: String): FolderResult<Unit> =
        if (isBackupName(name) || isPartialBackupName(name)) {
            folder.delete(name)
        } else {
            FolderResult.Failed(FolderError.FAILED)
        }
}
