/*
 * Instrumented tests of the backup folder on a device or emulator (`just android-device-test`):
 * `Documents/stargazing.tv/` through MediaStore, writing, listing, reading, replacing and deleting
 * a backup; no path outside the folder reachable through any name, through MediaStore or as plain
 * files, nor through a link on the device's own file system; and the folder this device uses, by
 * whether it has a folder picker. The same round trip as plain files in `Documents/stargazing.tv/`
 * needs "All files access", which Android grants only by killing the app's process: it runs only
 * when the access was granted before the tests (see docs/architecture/backups.md). Files the tests
 * write are removed afterwards.
 */
package tv.stargazing.app

import android.os.Build
import android.os.Environment
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.nio.file.Files
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import tv.stargazing.app.backups.BackupFolder
import tv.stargazing.app.backups.BackupFolders
import tv.stargazing.app.backups.CheckedBackupFolder
import tv.stargazing.app.backups.FileBackupFolder
import tv.stargazing.app.backups.FolderDescription
import tv.stargazing.app.backups.FolderError
import tv.stargazing.app.backups.FolderResult
import tv.stargazing.app.backups.MediaStoreBackupFolder
import tv.stargazing.app.backups.documentsFolder

@RunWith(AndroidJUnit4::class)
class BackupFolderTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val name = "stargazing-backup-2026-12-07T12-00-00Z-0a1b2c3d.json"

    /** Names that would reach outside the folder, or files in it that aren't backups. */
    private val refusedNames =
        listOf(
            "../$name",
            "../../Download/$name",
            "/sdcard/Documents/$name",
            "sub/$name",
            "..",
            "notes.txt",
            "$name/",
            "$name.partial.partial",
        )

    @After
    fun cleanUp() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val folder = MediaStoreBackupFolder(context.contentResolver)
            (folder.list() as? FolderResult.Done)?.value?.forEach { folder.delete(it) }
        }
    }

    @Test
    fun keepsBackupsInTheDocumentsFolderThroughMediaStore() {
        assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
        roundTrip(CheckedBackupFolder(MediaStoreBackupFolder(context.contentResolver)))
    }

    @Test
    fun keepsBackupsInTheDocumentsFolderAsFilesWithAllFilesAccess() {
        assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Environment.isExternalStorageManager())
        val folder = CheckedBackupFolder(FileBackupFolder(documentsFolder()))
        roundTrip(folder)
        assertEquals(FolderResult.Done(Unit), folder.write(name, "{}".toByteArray()))
        assertTrue(File(documentsFolder(), name).isFile)
        assertEquals(FolderResult.Done(Unit), folder.delete(name))
    }

    @Test
    fun reachesNothingOutsideTheFolderThroughMediaStore() {
        assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
        val folder = CheckedBackupFolder(MediaStoreBackupFolder(context.contentResolver))
        for (refused in refusedNames) {
            assertEquals(refused, FolderResult.Failed(FolderError.FAILED), folder.write(refused, "x".toByteArray()))
            assertEquals(refused, FolderResult.Failed(FolderError.FAILED), folder.read(refused))
            assertEquals(refused, FolderResult.Failed(FolderError.FAILED), folder.delete(refused))
        }
        assertEquals(FolderResult.Done(emptyList<String>()), folder.list())
    }

    @Test
    fun reachesNothingOutsideTheFolderAsFiles() {
        val root = File(context.filesDir, "backup-folder-test").apply { mkdirs() }
        val documents = File(root, "stargazing.tv")
        val outside = File(root, "outside.json").apply { writeText("untouched") }
        try {
            val folder = CheckedBackupFolder(FileBackupFolder(documents))
            for (refused in refusedNames + outside.absolutePath + "../${outside.name}") {
                assertEquals(refused, FolderResult.Failed(FolderError.FAILED), folder.write(refused, "x".toByteArray()))
                assertEquals(refused, FolderResult.Failed(FolderError.FAILED), folder.read(refused))
                assertEquals(refused, FolderResult.Failed(FolderError.FAILED), folder.delete(refused))
            }
            roundTrip(folder)
            // A link named like a backup, pointing outside, is neither read, followed nor deleted.
            Files.createSymbolicLink(File(documents, name).toPath(), outside.toPath())
            assertEquals(FolderResult.Failed(FolderError.NOT_FOUND), folder.read(name))
            assertEquals(FolderResult.Failed(FolderError.NOT_FOUND), folder.delete(name))
            assertEquals("untouched", outside.readText())
            assertEquals(setOf("outside.json", "stargazing.tv"), root.list()?.toSet())
        } finally {
            root.deleteRecursively()
        }
    }

    @Test
    fun usesThePickedFolderOrTheDocumentsFolderByWhetherThereIsAPicker() {
        val folders = BackupFolders(context)
        val description = folders.describe()
        if (folders.hasFolderPicker) {
            assertTrue(description is FolderDescription.None || description is FolderDescription.Picked)
        } else {
            assertTrue(description is FolderDescription.Documents)
            assertTrue(folders.current() is FolderResult.Done)
        }
    }

    /** Writes, lists, reads, replaces and deletes a backup in [folder]. */
    private fun roundTrip(folder: BackupFolder) {
        val bytes = "{\"format\":\"stargazing.backup\"}".toByteArray()
        assertEquals(FolderResult.Done(Unit), folder.write(name, bytes))
        assertEquals(FolderResult.Done(listOf(name)), folder.list())
        assertArrayEquals(bytes, (folder.read(name) as FolderResult.Done).value)
        assertEquals(FolderResult.Done(Unit), folder.write(name, "{}".toByteArray()))
        assertEquals(FolderResult.Done(listOf(name)), folder.list())
        assertArrayEquals("{}".toByteArray(), (folder.read(name) as FolderResult.Done).value)
        assertEquals(FolderResult.Done(Unit), folder.delete(name))
        assertEquals(FolderResult.Done(emptyList<String>()), folder.list())
        assertEquals(FolderResult.Failed(FolderError.NOT_FOUND), folder.read(name))
    }
}
