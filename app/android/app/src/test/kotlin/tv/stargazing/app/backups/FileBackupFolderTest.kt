/*
 * JVM tests of `Documents/stargazing.tv/` as plain files (FileBackupFolder.kt) and of the name
 * guard in front of every folder (CheckedBackupFolder.kt), over a temporary folder: atomic
 * writes, the size cap, and that no path outside the folder is reachable, through a name or
 * through a link.
 */
package tv.stargazing.app.backups

import java.io.File
import java.nio.file.Files
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FileBackupFolderTest {
    private val name = "stargazing-backup-2026-12-07T12-00-00Z-0a1b2c3d.json"
    private val root: File = Files.createTempDirectory("stargazing-backups").toFile()
    private val directory = File(root, "Documents/stargazing.tv")
    private val outside = File(root, "outside.json").apply { writeText("untouched") }
    private val folder = CheckedBackupFolder(FileBackupFolder(directory))

    @After
    fun removeTemporaryFolder() {
        root.deleteRecursively()
    }

    @Test
    fun createsTheFolderAndWritesAtomically() {
        assertEquals(FolderResult.Done(emptyList<String>()), folder.list())
        assertEquals(FolderResult.Done(Unit), folder.write(name, "{}".toByteArray()))
        assertEquals(listOf(name), directory.list()?.toList())
        assertArrayEquals("{}".toByteArray(), (folder.read(name) as FolderResult.Done).value)
    }

    @Test
    fun replacesALeftoverPartialFileWithoutWritingThroughALink() {
        directory.mkdirs()
        Files.createSymbolicLink(File(directory, "$name.partial").toPath(), outside.toPath())
        assertEquals(FolderResult.Done(Unit), folder.write(name, "new".toByteArray()))
        assertEquals("untouched", outside.readText())
        assertEquals("new", File(directory, name).readText())
    }

    @Test
    fun neverReadsOrDeletesThroughALink() {
        directory.mkdirs()
        Files.createSymbolicLink(File(directory, name).toPath(), outside.toPath())
        assertEquals(FolderResult.Failed(FolderError.NOT_FOUND), folder.read(name))
        assertEquals(FolderResult.Failed(FolderError.NOT_FOUND), folder.delete(name))
        assertTrue(outside.exists())
        assertEquals("untouched", outside.readText())
    }

    @Test
    fun listsBackupsAndPartialFilesOnlyNewestFirst() {
        directory.mkdirs()
        val older = "stargazing-backup-2026-12-01T12-00-00Z-zzzzzzzz.json"
        for (file in listOf(name, older, "$name.partial", "notes.txt", "$name.bak")) File(directory, file).writeText("{}")
        File(directory, "stargazing-backup-2026-12-09T12-00-00Z-0a1b2c3d.json").mkdir()
        Files.createSymbolicLink(File(directory, "stargazing-backup-2026-12-08T12-00-00Z-0a1b2c3d.json").toPath(), outside.toPath())
        assertEquals(FolderResult.Done(listOf("$name.partial", name, older)), folder.list())
    }

    @Test
    fun refusesEveryNameThatIsntABackupsWithoutTouchingAnything() {
        directory.mkdirs()
        File(directory, "notes.txt").writeText("mine")
        val names =
            listOf(
                "../outside.json",
                "../../outside.json",
                outside.absolutePath,
                "notes.txt",
                "sub/$name",
                "..",
                ".",
                "",
                "$name/",
                "$name.partial.partial",
            )
        for (refused in names) {
            assertEquals(refused, FolderResult.Failed(FolderError.FAILED), folder.write(refused, "x".toByteArray()))
            assertEquals(refused, FolderResult.Failed(FolderError.FAILED), folder.read(refused))
            assertEquals(refused, FolderResult.Failed(FolderError.FAILED), folder.delete(refused))
        }
        assertEquals("untouched", outside.readText())
        assertEquals("mine", File(directory, "notes.txt").readText())
        assertEquals(setOf("Documents", "outside.json"), root.list()?.toSet())
        assertEquals(listOf("notes.txt"), directory.list()?.toList())
    }

    @Test
    fun deletesAPartialFileOrABackup() {
        directory.mkdirs()
        File(directory, name).writeText("{}")
        File(directory, "$name.partial").writeText("{}")
        assertEquals(FolderResult.Done(Unit), folder.delete("$name.partial"))
        assertEquals(FolderResult.Done(Unit), folder.delete(name))
        assertEquals(FolderResult.Failed(FolderError.NOT_FOUND), folder.delete(name))
        assertEquals(emptyList<String>(), directory.list()?.toList())
    }

    @Test
    fun refusesToReadOrWritePastTheLargestBackup() {
        directory.mkdirs()
        File(directory, name).writeBytes(ByteArray(MAXIMUM_BACKUP_BYTES + 1))
        assertEquals(FolderResult.Failed(FolderError.TOO_LARGE), folder.read(name))
        val other = "stargazing-backup-2026-12-01T12-00-00Z-0a1b2c3d.json"
        assertEquals(FolderResult.Failed(FolderError.TOO_LARGE), folder.write(other, ByteArray(MAXIMUM_BACKUP_BYTES + 1)))
        assertFalse(File(directory, other).exists())
    }

    @Test
    fun reportsAFolderThatIsAFile() {
        directory.parentFile?.mkdirs()
        directory.writeText("not a folder")
        assertEquals(FolderResult.Failed(FolderError.FOLDER_MISSING), folder.list())
        assertEquals(FolderResult.Failed(FolderError.FOLDER_MISSING), folder.read(name))
    }
}
