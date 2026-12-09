/*
 * JVM tests of a picked folder's backups (TreeBackupFolder.kt) over a folder in memory: atomic
 * writes through a renamed partial file, or under the final name when the provider can't rename;
 * documents the provider named otherwise deleted; folders and other files left alone.
 */
package tv.stargazing.app.backups

import org.junit.Assert.assertEquals
import org.junit.Test

class TreeBackupFolderTest {
    private val name = "stargazing-backup-2026-12-07T12-00-00Z-0a1b2c3d.json"

    @Test
    fun writesThePartialFileThenRenamesIt() {
        val tree = FakeDocumentTree()
        tree.add("$name.partial", "leftover")
        assertEquals(FolderResult.Done(Unit), TreeBackupFolder(tree).write(name, "{\"a\":1}".toByteArray()))
        assertEquals(listOf(name), tree.names())
        assertEquals("{\"a\":1}", tree.text(name))
    }

    @Test
    fun replacesABackupOfTheSameName() {
        val tree = FakeDocumentTree()
        tree.add(name, "old")
        TreeBackupFolder(tree).write(name, "new".toByteArray())
        assertEquals(listOf(name), tree.names())
        assertEquals("new", tree.text(name))
    }

    @Test
    fun writesUnderTheFinalNameWhenTheProviderCantRename() {
        val tree = FakeDocumentTree(renames = false)
        assertEquals(FolderResult.Done(Unit), TreeBackupFolder(tree).write(name, "{}".toByteArray()))
        assertEquals(listOf(name), tree.names())
    }

    @Test
    fun deletesADocumentTheProviderNamedOtherwise() {
        for (renames in listOf(true, false)) {
            val tree = FakeDocumentTree(renames)
            tree.nameAs = { "$it.json" }
            assertEquals(FolderResult.Failed(FolderError.FAILED), TreeBackupFolder(tree).write(name, "{}".toByteArray()))
            assertEquals(emptyList<String>(), tree.names())
        }
    }

    @Test
    fun leavesNothingBehindWhenAWriteFails() {
        val tree = FakeDocumentTree()
        tree.add("stargazing-backup-2026-12-06T12-00-00Z-0a1b2c3d.json", "earlier")
        tree.failWrites = true
        assertEquals(FolderResult.Failed(FolderError.FULL), TreeBackupFolder(tree).write(name, "{}".toByteArray()))
        assertEquals(listOf("stargazing-backup-2026-12-06T12-00-00Z-0a1b2c3d.json"), tree.names())
    }

    @Test
    fun listsFilesOnly() {
        val tree = FakeDocumentTree()
        tree.add(name)
        tree.add("notes.txt")
        tree.add("stargazing-backup-2026-12-08T12-00-00Z-0a1b2c3d.json", isDirectory = true)
        assertEquals(FolderResult.Done(listOf(name, "notes.txt")), TreeBackupFolder(tree).list())
    }

    @Test
    fun neverReadsOrDeletesAFolder() {
        val tree = FakeDocumentTree()
        tree.add(name, isDirectory = true)
        val folder = TreeBackupFolder(tree)
        assertEquals(FolderResult.Failed(FolderError.NOT_FOUND), folder.read(name))
        assertEquals(FolderResult.Failed(FolderError.NOT_FOUND), folder.delete(name))
        assertEquals(listOf(name), tree.names())
    }

    @Test
    fun reportsAFolderThatIsGone() {
        val tree = FakeDocumentTree()
        tree.available = false
        val folder = TreeBackupFolder(tree)
        assertEquals(FolderResult.Failed(FolderError.FOLDER_MISSING), folder.list())
        assertEquals(FolderResult.Failed(FolderError.FOLDER_MISSING), folder.write(name, "{}".toByteArray()))
    }

    @Test
    fun readsAndDeletesABackup() {
        val tree = FakeDocumentTree()
        tree.add(name, "{\"b\":2}")
        val folder = TreeBackupFolder(tree)
        val read = folder.read(name)
        assertEquals("{\"b\":2}", (read as FolderResult.Done).value.decodeToString())
        assertEquals(FolderResult.Done(Unit), folder.delete(name))
        assertEquals(FolderResult.Failed(FolderError.NOT_FOUND), folder.read(name))
    }
}
