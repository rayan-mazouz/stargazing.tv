/*
 * A folder the user picked through the Storage Access Framework (AGENTS.md, Backups), over its
 * documents (DocumentTree, so the rules here are tested on the JVM; ContentDocumentTree.kt is the
 * real one). A backup is written to a `.partial` document renamed once whole when the folder's
 * provider supports renaming, and otherwise under its final name. A provider may name a document
 * other than asked (adding an extension, or " (1)" beside a file of the same name): such a
 * document is deleted and the write fails, so no file the app didn't name is ever left there.
 */
package tv.stargazing.app.backups

import java.io.FileNotFoundException
import java.io.IOException

/** The documents of a picked folder (its direct children only). */
interface DocumentTree {
    /** A document of the folder. */
    data class Document(val id: String, val name: String, val isDirectory: Boolean)

    /** Whether the folder still exists and the app may still use it. */
    fun isAvailable(): Boolean

    /** The folder's documents. */
    fun children(): List<Document>

    /** Creates an empty document named (as asked) [name]; the provider may name it otherwise. */
    fun create(name: String, mimeType: String): Document

    /** Replaces the content of [document] with [bytes], flushed to the disk. */
    fun write(document: Document, bytes: ByteArray)

    /** The content of [document], `null` past [MAXIMUM_BACKUP_BYTES]. */
    fun read(document: Document): ByteArray?

    /** Whether the provider renames [document]. */
    fun canRename(document: Document): Boolean

    /** Renames [document] (asked as [name]; the provider may name it otherwise). */
    fun rename(document: Document, name: String): Document

    fun delete(document: Document)
}

/** The picked folder [tree] as a backup folder. */
class TreeBackupFolder(private val tree: DocumentTree) : BackupFolder {
    override fun list(): FolderResult<List<String>> =
        guarded { FolderResult.Done(tree.children().filter { !it.isDirectory }.map { it.name }) }

    override fun write(name: String, bytes: ByteArray): FolderResult<Unit> =
        guarded {
            val partialName = partialNameOf(name)
            deleteAll(partialName)
            val partial = tree.create(partialName, "application/octet-stream")
            if (partial.name != partialName) return@guarded discard(partial)
            writeOrDiscard(partial, bytes)
            if (tree.canRename(partial)) {
                // Renaming over an existing name would give the backup another name.
                deleteAll(name)
                val renamed =
                    try {
                        tree.rename(partial, name)
                    } catch (exception: IOException) {
                        tree.delete(partial)
                        throw exception
                    }
                if (renamed.name != name) return@guarded discard(renamed)
            } else {
                tree.delete(partial)
                deleteAll(name)
                val document = tree.create(name, "application/json")
                if (document.name != name) return@guarded discard(document)
                writeOrDiscard(document, bytes)
            }
            FolderResult.Done(Unit)
        }

    override fun read(name: String): FolderResult<ByteArray> =
        guarded {
            val document = find(name).firstOrNull() ?: return@guarded FolderResult.Failed(FolderError.NOT_FOUND)
            val bytes = tree.read(document) ?: return@guarded FolderResult.Failed(FolderError.TOO_LARGE)
            FolderResult.Done(bytes)
        }

    override fun delete(name: String): FolderResult<Unit> =
        guarded {
            val documents = find(name)
            if (documents.isEmpty()) return@guarded FolderResult.Failed(FolderError.NOT_FOUND)
            for (document in documents) tree.delete(document)
            FolderResult.Done(Unit)
        }

    private fun find(name: String): List<DocumentTree.Document> = tree.children().filter { !it.isDirectory && it.name == name }

    private fun deleteAll(name: String) {
        for (document in find(name)) tree.delete(document)
    }

    private fun writeOrDiscard(document: DocumentTree.Document, bytes: ByteArray) {
        try {
            tree.write(document, bytes)
        } catch (exception: IOException) {
            tree.delete(document)
            throw exception
        }
    }

    /** Deletes [document], which the provider named otherwise than asked, and fails. */
    private fun discard(document: DocumentTree.Document): FolderResult<Unit> {
        tree.delete(document)
        return FolderResult.Failed(FolderError.FAILED)
    }

    /** [operation]'s result, its storage failures turned into errors. */
    private fun <Value> guarded(operation: () -> FolderResult<Value>): FolderResult<Value> =
        try {
            if (!tree.isAvailable()) FolderResult.Failed(FolderError.FOLDER_MISSING) else operation()
        } catch (_: FileNotFoundException) {
            FolderResult.Failed(if (tree.isAvailable()) FolderError.NOT_FOUND else FolderError.FOLDER_MISSING)
        } catch (exception: IOException) {
            FolderResult.Failed(storageError(exception))
        } catch (_: SecurityException) {
            FolderResult.Failed(FolderError.PERMISSION_DENIED)
        } catch (_: IllegalArgumentException) {
            // A provider refuses a document of a folder that is gone.
            FolderResult.Failed(FolderError.FOLDER_MISSING)
        }
}
